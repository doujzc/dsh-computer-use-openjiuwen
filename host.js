import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, watch, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { createMcpToolDefinition } from '@deepseek-ai/dsh-mcp-client'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'
import catalog from './builtin-tools.json' with { type: 'json' }
import pin from './runtime-release.json' with { type: 'json' }
import { compiler, invokeModel, textResult } from './compile.js'
import { loadConfig, publicConfig, saveConfig } from './decisions.js'
import { runDiagnostics } from './health.js'
import { OperationMonitor } from './monitor.js'
import { RuntimeInstaller, sourceSettings } from './runtime-host.js'
import { Sessions, checkoutPython, runtimeScript } from './sessions.js'

export const name = 'openjiuwen-computer-use'
export const inject = ['tools']
const defaults = { source: 'git', repository: 'https://github.com/openjiuwen-ai/computer-use.git', branch: 'develop' }
const route = '/api/openjiuwen-computer-use'
const standalone = Symbol('standalone')
const execute = promisify(execFile)

function readJson(path, fallback) {
  try { return JSON.parse(readFileSync(path, 'utf8')) }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error }
}

function waitFor(promise, signal) {
  if (!signal) return promise
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export function apply(ctx) {
  const root = resolve(process.env.DSH_HOME || join(homedir(), '.dsh'), name)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const installer = new RuntimeInstaller(root)
  const monitor = new OperationMonitor(root, installer.python, error => ctx.logger?.warn('Operation monitor: ' + error.message))
  const sessions = new Sessions({ root, python: installer.python, monitor })
  let historyStore
  ctx.inject(['sessionPersistence'], scope => {
    historyStore = scope.sessionPersistence
    scope.on?.('dispose', () => { if (historyStore === scope.sessionPersistence) historyStore = undefined })
  })
  const prefsFile = join(root, 'compile.json'), modelFile = join(root, 'decisions.json')
  const library = join(homedir(), '.computer-use', 'agent', 'compile')
  let prefs = readJson(prefsFile, { enabled: false, hidden: [], packages: [] })
  let model = loadConfig(modelFile)
  const methodDisabled = id => prefs.hidden.includes(id) || (prefs.packages || []).includes(id.split('.')[0])
  const turns = new Map(), completed = new Map()
  let active, checkout, supported = {}
  let registrations = [], signature
  let transition = Promise.resolve(), stopped = false
  let modelHost
  ctx.inject(['llm'], scope => {
    modelHost = scope
    scope.on?.('dispose', () => { if (modelHost === scope) modelHost = undefined })
  })
  const warn = error => ctx.logger?.warn('Computer Use: ' + error.message)

  // A settings change retires this host's namespaces. A user-requested reset also reaps
  // processes left by previous hosts of the same installation.
  function reset(ownedOnly) {
    turns.clear()
    completed.clear()
    transition = transition.catch(() => {}).then(() => sessions.reset({ ownedOnly }))
    transition.catch(warn)
    return transition
  }

  function install(settings) {
    return installer.start(settings, async () => {
      if (!stopped) { load(); await transition }
    })
  }

  function needsBuiltin() {
    if (!active) return true
    if (active.mode !== 'builtin') return false
    const asset = pin.assets[process.platform + '-' + process.arch]
    return active.commit !== pin.commit || (asset && active.fingerprint !== asset.sha256)
  }

  async function ready(signal) {
    if (needsBuiltin()) await waitFor(installer.pending ?? install({ source: 'builtin', firstUse: true }), signal)
    let barrier
    do { barrier = transition; await waitFor(barrier, signal) } while (barrier !== transition)
    signal?.throwIfAborted()
    if (stopped || !checkout) throw new Error('Computer Use is unavailable')
    return checkout
  }

  function registerTools() {
    const sourceTools = needsBuiltin() ? catalog : active.tools
    const compileEnabled = Boolean(supported.compile && prefs.enabled)
    const nextSignature = JSON.stringify([sourceTools.map(t => [t.name, t.description, t.inputSchema, t.outputSchema]), compileEnabled])
    if (signature === nextSignature) return
    const definitions = sourceTools.map(tool => createMcpToolDefinition(ctx, {
      name: tool.name, rawName: tool.name, description: tool.description,
      inputSchema: tool.inputSchema, outputSchema: tool.outputSchema,
      call: async (args, execution) => {
        const key = execution.agent?.session.id ?? standalone
        const record = tool.name === 'computer_use' ? monitor.begin(key, execution.callId, args) : undefined
        try {
          const directory = await ready(execution.signal)
          const current = active.tools.find(item => item.name === tool.name)
          if (!current) throw new Error('The selected SDK no longer provides ' + tool.name)
          const turn = turns.get(key)
          const result = await sessions.call(key, directory, current, args, execution.signal, supported.decisions ? model : undefined, record)
          monitor.finish(record, result)
          if (turn && turns.get(key) === turn && tool.name === 'computer_use') turn.calls.push({ args, raw: textResult(result) })
          return result
        } catch (error) {
          monitor.finish(record, null, error)
          throw error
        }
      },
    }))
    if (compileEnabled) {
      const string = { type: 'string' }
      const tools = [
        ['list_compiled', 'List available compiled desktop methods, their versions and parameters.', {}, []],
        ['compile_task', 'On user request compile the last completed desktop task in this conversation, or revise a method. Returns a verified method or a draft to validate.', { instruction: string, program_id: string }, []],
        ['run_compiled', 'Run one selected compiled method or validate a returned draft with the supplied parameters.', { program_id: string, parameters: { type: 'object' }, version: string }, ['program_id', 'parameters']],
      ]
      for (const [name, description, properties, required] of tools) {
        definitions.push(createMcpToolDefinition(ctx, { name, rawName: name, description,
          inputSchema: { type: 'object', properties, required, additionalProperties: false },
          call: async (args, execution) => {
            const directory = await ready(execution.signal)
            const session = execution.agent.session.id
            if (!prefs.enabled || !supported.compile) throw new Error('Compile is disabled')
            if (args.program_id && methodDisabled(args.program_id)) throw new Error('This compiled method is disabled')
            const op = { list_compiled: 'list', compile_task: 'compile', run_compiled: 'run' }[name]
            let result = await compiler(directory, library, { ...args, op, session, disabled: prefs.hidden, packages: prefs.packages || [], source: op === 'compile' ? completed.get(session) : undefined }, {
              signal: execution.signal, model: messages => {
                if (!modelHost?.llm) throw new Error('Compile needs a DSH conversation model')
                return invokeModel(modelHost, execution, messages)
              },
              desktop: async input => {
                if (directory !== checkout || !prefs.enabled) throw new Error('The active SDK or Compile setting has changed')
                return textResult(await sessions.call(session, directory, { name: 'computer_use' }, input, execution.signal, supported.decisions ? model : undefined))
              },
            })
            if (op === 'list') result = result.filter(row => !methodDisabled(row.program_id))
            return { content: [{ type: 'text', text: JSON.stringify(result) }] }
          },
        }))
      }
    }
    for (const remove of registrations) remove()
    registrations = []
    signature = undefined
    try {
      for (const definition of definitions) registrations.push(ctx.tools.register(definition))
      signature = nextSignature
    } catch (error) {
      for (const remove of registrations) remove()
      registrations = []
      throw error
    }
  }

  function load() {
    const next = readJson(join(root, 'active.json'), undefined)
    const directory = next && join(root, 'releases', next.directory)
    if (checkout && directory !== checkout) reset(true)
    checkout = directory
    active = next
    supported = next?.capabilities ?? {
      compile: Boolean(directory && existsSync(join(directory, 'computer_use_agent', 'compile', 'compiler.py'))),
      decisions: Boolean(directory && existsSync(join(directory, 'computer_use_engine', 'decisions', '__init__.py'))),
    }
    registerTools()
  }

  function status() {
    const saved = readJson(join(root, 'settings.json'), defaults)
    const settings = (installer.job.busy || installer.job.error) && installer.requested
      ? installer.requested : { ...saved, source: saved.source ?? saved.mode ?? 'git' }
    const version = active && { mode: active.mode ?? 'git', repository: active.repository, branch: active.branch,
      commit: active.commit, path: active.mode === 'local' ? active.repository : undefined,
      version: active.version, directory: checkout, driver: active.driver, fingerprint: active.fingerprint, dirty: active.dirty }
    return { settings, active: version ?? null, job: installer.status, log: join(root, 'sync.log'),
      platform: process.platform, compile: { ...prefs, supported: supported.compile },
      decisions: { ...publicConfig(model), supported: supported.decisions } }
  }

  ctx.inject(['connection'], web => {
    const register = (path, method, fetch) => web.connection.fetch.register({
      path: route + '/' + path, methods: [method], requestBody: 'buffered', fetch,
    })
    register('status', 'GET', () => Response.json(status(), { headers: { 'Cache-Control': 'no-store' } }))
    register('preview', 'GET', request => {
      const query = new URL(request.url).searchParams, key = query.get('session')
      if (!key) return new Response('Expected a conversation', { status: 400 })
      return sessions.previews.response(key, query.get('frames') !== '0', request.signal)
    })
    const post = (path, fn) => register(path, 'POST', async request => {
      if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response('Expected JSON', { status: 415 })
      let body
      try { body = await request.json() } catch { return new Response('Expected JSON', { status: 400 }) }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return new Response('Expected a JSON object', { status: 400 })
      try { return await fn(body, request.signal) }
      catch (error) {
        return new Response(error.stderr?.trim() || error.message, { status: error instanceof TypeError ? 400 : 500 })
      }
    })
    const start = settings => {
      if (installer.pending) return new Response('An SDK installation is in progress', { status: 409 })
      install(settings).catch(warn)
      return Response.json(status(), { status: 202 })
    }
    post('monitor', async body => {
      await monitor.show(typeof body.session === 'string' ? body.session : null, body.language === 'zh' ? 'zh' : 'en')
      void monitor.history(historyStore)
      return Response.json({ open: true })
    })
    post('sync', body => start(sourceSettings(body)))
    post('restore', () => start({ source: 'builtin' }))
    post('check', async (body, signal) => {
      const settings = sourceSettings(body)
      const tip = await installer.check(settings, signal)
      const bundledUpstream = active?.mode === 'builtin' && active.repository === pin.repository && tip.repository === defaults.repository
      const same = active && (settings.source === 'local' ? active.mode === 'local' && active.repository === tip.repository
        : active.mode !== 'local' && (active.repository === tip.repository || bundledUpstream))
      const current = same && (settings.source === 'local' ? active.fingerprint === tip.fingerprint : active.commit === tip.commit)
      return Response.json({ ...tip, comparison: !active ? 'uninstalled' : !same ? 'differentSource' : current ? 'current' : 'available' })
    })
    post('permissions', async (_, signal) => {
      const directory = await ready(signal)
      const { stdout } = await execute(checkoutPython(directory), ['-I', runtimeScript, 'permissions', directory],
        { cwd: directory, env: scrubbedParentEnv(), timeout: 20000, windowsHide: true, signal })
      return Response.json(JSON.parse(stdout))
    })
    post('diagnostics', async (body, signal) => {
      const directory = await ready(signal)
      const conversation = typeof body.session === 'string' && body.session ? body.session : null
      return Response.json(await runDiagnostics(sessions, conversation, directory, active.tools, signal, supported.decisions ? model : undefined))
    })
    post('reset', async () => { await reset(false); return Response.json(status()) })
    post('decisions', async body => {
      const next = saveConfig(modelFile, body, model)
      if (next !== model) {
        model = next
        if (supported.decisions) await reset(true)
      }
      return Response.json({ ...publicConfig(model), supported: supported.decisions })
    })
    post('compile', async (body, signal) => {
      if (body.action === 'list') return Response.json(supported.compile
        ? await compiler(checkout, library, { op: 'list' }, { signal }) : [])
      if (typeof body.enabled !== 'boolean') throw new TypeError('Expected a switch value')
      let next
      if (body.action === 'toggle') next = { ...prefs, enabled: body.enabled }
      else if (['method', 'package'].includes(body.action) && typeof body.id === 'string' && body.id) {
        const field = body.action === 'package' ? 'packages' : 'hidden'
        const hidden = new Set(prefs[field])
        if (body.enabled) hidden.delete(body.id)
        else hidden.add(body.id)
        next = { ...prefs, [field]: [...hidden] }
      } else throw new TypeError('Unknown Compile action')
      const temp = prefsFile + '.' + randomUUID()
      writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flag: 'wx' })
      renameSync(temp, prefsFile)
      const changed = prefs.enabled !== next.enabled
      prefs = next
      if (changed) { turns.clear(); completed.clear(); registerTools() }
      return Response.json({ ...prefs, supported: supported.compile })
    })
  })

  load()
  const watcher = watch(root, (_, file) => {
    if (file !== 'active.json' || stopped) return
    try { load() } catch (error) { warn(error) }
  })
  watcher.unref()
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/end') sessions.previews.end(session.id)
    if (!prefs.enabled || !supported.compile) return
    const id = session.id
    if (event.type === 'turn/start') turns.set(id, { id: randomUUID(), query: '', answer: '', calls: [] })
    const turn = turns.get(id)
    if (!turn) return
    if (event.type === 'user/message' || event.type === 'assistant/message') {
      const text = (event.data.message?.content ?? event.data.content ?? []).filter(block => block.type === 'text').map(block => block.text).join(' ')
      if (text) turn[event.type === 'user/message' ? 'query' : 'answer'] = text
    }
    if (event.type === 'turn/end') {
      if (event.data.reason.kind === 'completed' && turn.query && turn.answer && turn.calls.some(c => !c.raw.isError)) completed.set(id, turn)
      turns.delete(id)
    }
  }, { global: true })
  ctx.on('session/disposed', session => { turns.delete(session.id); completed.delete(session.id); void sessions.release(session.id).catch(warn) }, { global: true })
  ctx.on('dispose', async () => {
    stopped = true
    watcher.close()
    for (const remove of registrations) remove()
    await transition.catch(() => {})
    await sessions.close()
    await monitor.close()
  })
}
