import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'
import metadata from './package.json' with { type: 'json' }
import { decisionsEnvironment } from './decisions.js'
import { Previews } from './preview.js'

export const runtimeScript = fileURLToPath(new URL('./runtime.py', import.meta.url))
const ownerScript = fileURLToPath(new URL('./runtime_owner.py', import.meta.url))
const execute = promisify(execFile)

export function checkoutPython(checkout) {
  return join(checkout, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
}

async function clean(root, token, python, checkoutPython) {
  if (!root) return
  // The DSH interpreter remains available if the SDK checkout itself was damaged or removed.
  const executable = python?.file ?? checkoutPython ?? (process.platform === 'win32' ? 'python.exe' : 'python3')
  await execute(executable, [...(python?.prefix ?? []), '-I', ownerScript, 'clean', root, ...(token ? [token] : [])],
    { windowsHide: true, env: scrubbedParentEnv() })
}

async function connect(checkout, key, previews, decisions, { root, python: recovery, adopt, monitor }) {
  const client = new Client({ name: metadata.name, version: metadata.version }, {
    capabilities: { experimental: { 'computer-use-preview': { version: 2 } } },
  })
  const token = randomUUID()
  const registry = join(root, 'session-owners')
  mkdirSync(registry, { recursive: true, mode: 0o700 })
  mkdirSync(join(registry, token), { mode: 0o700 })
  const python = checkoutPython(checkout)
  const transport = new StdioClientTransport({
    command: python,
    args: ['-I', ownerScript, 'serve', root, token, runtimeScript, 'serve', checkout],
    cwd: checkout,
    env: { ...decisionsEnvironment(scrubbedParentEnv(), decisions), COMPUTER_USE_PREVIEW_LOCAL_MEDIA: '1', DSH_OPENJIUWEN_OWNER: token,
      ...(monitor && typeof key === 'string' ? { DSH_COMPUTER_USE_MONITOR: monitor.path } : {}) },
    stderr: 'inherit',
  })
  let stopping
  const connection = { client, token, closed: false, stop() {
    return stopping ??= Promise.all([transport.close(), clean(root, token, recovery, python)])
  } }
  // Reset can stop discovery/initialize even before MCP connect() has returned.
  adopt(connection)
  client.fallbackNotificationHandler = async notice => {
    if (notice.method === 'notifications/computer-use/preview') previews.notice(key, client, notice.params)
  }
  client.onclose = () => { connection.closed = true; previews.end(key, client) }
  try {
    await client.connect(transport, { timeout: 30000 })
    return connection
  } catch (error) {
    await connection.stop()
    throw error
  }
}

function stop(connection) {
  if (connection) return connection.stop ? connection.stop() : connection.client.close()
}

function abortable(work, signal, reason) {
  if (signal.aborted) return Promise.reject(reason())
  return new Promise((resolve, reject) => {
    const abort = () => reject(reason())
    signal.addEventListener('abort', abort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

export class Sessions {
  #entries = new Map()
  #releases = new Map()
  #maintenance = Promise.resolve()
  #diagnostics = new Map()
  #closed = false
  previews = new Previews()

  constructor(options) {
    if (typeof options === 'function') options = { open: options }
    this.root = options?.root
    this.python = options?.python
    this.monitor = options?.monitor
    this.open = options?.open ?? connect
  }

  #run(key, checkout, signal, decisions, invoke) {
    if (this.#closed) return Promise.reject(new Error('Computer Use has stopped'))
    let entry = this.#entries.get(key)
    if (!entry) {
      entry = { controller: new AbortController(), tail: Promise.all([this.#maintenance, this.#releases.get(key)]) }
    }
    this.#entries.delete(key)
    this.#entries.set(key, entry)
    const life = entry.controller.signal
    const active = signal ? AbortSignal.any([life, signal]) : life
    entry.requested = checkout
    entry.settings = decisions
    let invoked = false
    const work = entry.tail.then(async () => {
      active.throwIfAborted()
      if (entry.connection && (entry.checkout !== checkout || entry.decisions !== decisions || entry.connection.closed)) {
        await stop(entry.connection)
        entry.connection = null
        active.throwIfAborted()
      }
      if (!entry.connection) {
        const adopt = connection => { entry.connection = connection }
        let connection
        try {
          connection = await this.open(checkout, key, this.previews, decisions, { root: this.root, python: this.python, adopt, monitor: this.monitor })
        } catch (error) {
          entry.connection = null
          throw error
        }
        if (life.aborted) {
          if (entry.connection !== connection) await stop(connection)
          life.throwIfAborted()
        }
        entry.connection = connection
        entry.checkout = checkout
        entry.decisions = decisions
      }
      active.throwIfAborted()
      invoked = true
      return invoke({ key, client: entry.connection.client, token: entry.connection.token, signal: active })
    })
    // A caller may cancel while queued. Its place in the queue remains ordered until
    // the previous call settles or a reset detaches the entire old generation.
    entry.tail = work.catch(() => {})
    return abortable(work, active, () => {
      if (!life.aborted || active.reason !== life.reason) return active.reason
      return invoked ? life.reason : new Error('Computer Use session was reset before dispatch. Code execution did not start.')
    })
  }

  call(key, checkout, tool, args, signal, decisions, record) {
    return this.#run(key, checkout, signal, decisions, async ({ client, signal, token }) => {
      if (tool.name === 'computer_use_reset') this.previews.end(key)
      const view = tool.name === 'computer_use' ? this.previews.begin(key, client, args.title) : null
      this.monitor?.assign(record, token)
      try {
        const result = await client.callTool(
          { name: tool.name, arguments: args }, { signal, timeout: 180000, toolDefinition: tool },
        )
        this.previews.result(key, view, result)
        return result
      } finally {
        this.monitor?.unassign(record)
      }
    })
  }

  async diagnose(key, checkout, signal, inspect, decisions) {
    const matches = entry => entry?.requested === checkout && entry.settings === decisions
    const existing = matches(this.#entries.get(key)) ? key
      : [...this.#entries].reverse().find(([, entry]) => matches(entry))?.[0]
    if (existing !== undefined && !this.#diagnostics.has(existing)) {
      return this.#run(existing, checkout, signal, decisions, inspect)
    }
    const temporary = existing ?? Symbol('SDK diagnostics')
    this.#diagnostics.set(temporary, (this.#diagnostics.get(temporary) ?? 0) + 1)
    try { return await this.#run(temporary, checkout, signal, decisions, inspect) }
    finally {
      const remaining = this.#diagnostics.get(temporary) - 1
      if (remaining) this.#diagnostics.set(temporary, remaining)
      else {
        this.#diagnostics.delete(temporary)
        await this.release(temporary)
      }
    }
  }

  release(key) {
    const entry = this.#entries.get(key)
    if (!entry) return this.#releases.get(key) ?? Promise.resolve()
    this.#entries.delete(key)
    this.previews.end(key)
    entry.controller.abort(new Error('Computer Use session was reset. Previously sent actions may have run.'))
    const pending = Promise.all([this.#releases.get(key), stop(entry.connection)]).finally(() => {
      if (this.#releases.get(key) === pending) this.#releases.delete(key)
    })
    this.#releases.set(key, pending)
    return pending
  }

  reset({ ownedOnly = false } = {}) {
    for (const key of [...this.#entries.keys()]) this.release(key)
    const previous = this.#maintenance
    const done = Promise.allSettled([previous, ...this.#releases.values()]).then(async results => {
      if (!ownedOnly) await clean(this.root, null, this.python)
      const failed = results.find(result => result.status === 'rejected')
      if (failed && ownedOnly) throw failed.reason
    })
    this.#maintenance = done.catch(() => {})
    return done
  }

  async close() {
    this.#closed = true
    this.previews.close()
    await this.reset({ ownedOnly: true })
  }
}
