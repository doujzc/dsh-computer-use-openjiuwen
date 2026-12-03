import { execFile, spawn } from 'node:child_process'
import { closeSync, existsSync, fstatSync, openSync, readSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'
import { runtimeScript } from './sessions.js'

const execute = promisify(execFile)

function primaryPython(home) {
  const windows = process.platform === 'win32'
  const roots = [join(home, 'dsh-runtimes', 'dsh-primary-runtime'),
    join(homedir(), '.dsh', 'dsh-runtimes', 'dsh-primary-runtime')]
  if (process.resourcesPath) roots.push(join(process.resourcesPath, 'runtime', 'primary-runtime'))
  // The desktop CLI and service may run with the Node shipped inside the app.
  for (let directory = dirname(process.execPath);;) {
    roots.push(join(directory, 'primary-runtime'))
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  if (process.platform === 'darwin') roots.push('/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime')
  const relative = windows ? ['python.exe', 'Scripts/python.exe'] : ['bin/python3.12']
  for (const root of new Set(roots)) {
    for (const name of relative) {
      const file = join(root, 'dependencies', 'python', name)
      if (existsSync(file)) return { file, prefix: [] }
    }
  }
  // Standalone DSH CLI installations can supply the same CPython ABI on PATH.
  return windows ? { file: 'py', prefix: ['-3.12'] } : { file: 'python3.12', prefix: [] }
}

export function buildEnvironment() {
  const env = scrubbedParentEnv()
  // Git treats indexed command-line settings as one group. DSH can redact
  // GIT_CONFIG_KEY_n; never restore filtered values from the parent.
  const count = Number(env.GIT_CONFIG_COUNT)
  if (env.GIT_CONFIG_COUNT !== undefined) {
    const indices = Object.keys(env).filter(name => /^GIT_CONFIG_KEY_\d+$/.test(name))
    const complete = Number.isSafeInteger(count) && count >= 0 && count <= indices.length &&
      Array.from({ length: count }, (_, i) => i).every(i =>
        env['GIT_CONFIG_KEY_' + i] && env['GIT_CONFIG_VALUE_' + i] !== undefined)
    if (!complete) {
      for (const name of Object.keys(env)) {
        if (/^GIT_CONFIG_(?:COUNT|(?:KEY|VALUE)_\d+)$/i.test(name)) delete env[name]
      }
    }
  }
  // A Windows desktop host commonly inherits "Path". Node passes only one
  // spelling to the child when environment keys differ solely in case.
  const windows = process.platform === 'win32'
  const key = windows ? Object.keys(env).find(key => key.toUpperCase() === 'PATH') ?? 'Path' : 'PATH'
  const paths = [env[key], join(homedir(), '.cargo', 'bin'), join(homedir(), '.local', 'bin')]
  if (windows) {
    if (env.LOCALAPPDATA) paths.push(join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'))
    if (env.ProgramFiles) paths.push(join(env.ProgramFiles, 'Git', 'cmd'))
  } else paths.push('/opt/homebrew/bin', '/usr/local/bin')
  return { ...env, [key]: paths.filter(Boolean).join(delimiter), GIT_TERMINAL_PROMPT: '0', UV_NO_PROGRESS: '1' }
}

// SwiftPM reports tasks as "[completed / total]". Read only the current build
// and only while a settings view is asking; sync.log remains the full transcript.
function latestBuildTasks(path, start) {
  let file
  try {
    file = openSync(path, 'r')
    const end = fstatSync(file).size
    const position = Math.max(start, end - 32 * 1024)
    if (position >= end) return
    const buffer = Buffer.alloc(end - position)
    const size = readSync(file, buffer, 0, buffer.length, position)
    const lines = buffer.toString('utf8', 0, size).split(/\r\n|[\r\n]/)
    // Both ends of a live tail can contain a partial line.
    lines.pop()
    if (position > start) lines.shift()
    for (const line of lines.reverse()) {
      const match = /^\s*\[\s*(\d+)\s*\/\s*(\d+)\s*\]/u.exec(line)
      if (!match) continue
      const done = Number(match[1]), total = Number(match[2])
      if (Number.isSafeInteger(total) && total > 0 && done <= total) return { done, total }
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  } finally {
    if (file !== undefined) closeSync(file)
  }
}


export class RuntimeInstaller {
  constructor(root) {
    this.root = root
    this.python = primaryPython(dirname(root))
    this.job = { phase: 'idle', busy: false }
  }

  get status() {
    if (process.platform === 'darwin' && this.job.phase === 'build' && this.job.busy && Number.isSafeInteger(this.buildStart)) {
      const tasks = latestBuildTasks(join(this.root, 'sync.log'), this.buildStart)
      if (tasks) this.job.tasks = tasks
    }
    return this.job
  }

  run(args, opts = {}) {
    return execute(this.python.file, [...this.python.prefix, '-I', runtimeScript, ...args],
      { cwd: this.root, env: buildEnvironment(), windowsHide: true, ...opts })
  }

  async check(settings, signal) {
    if (settings.source === 'local') {
      const { stdout } = await this.run(['local-check', settings.path], { timeout: 120000, signal })
      return JSON.parse(stdout)
    }
    const { stdout } = await this.run(['check', settings.repository, settings.branch], { timeout: 40000, signal })
    return { repository: settings.repository, branch: settings.branch, commit: stdout.trim() }
  }

  start(settings, onInstalled) {
    if (this.pending) return this.pending
    const mode = settings.source
    if (mode !== 'builtin') this.requested = settings
    this.job = { phase: 'check', busy: true, mode }
    this.buildStart = undefined
    const args = mode === 'builtin' ? [settings.firstUse ? 'ensure' : 'builtin', this.root]
      : mode === 'local' ? ['local', this.root, settings.path] : ['sync', this.root, settings.repository, settings.branch]
    // Preparation is shared by all waiters. Cancelling a chat does not cancel another chat's install.
    this.pending = new Promise((resolve, reject) => {
      const child = spawn(this.python.file, [...this.python.prefix, '-I', runtimeScript, ...args],
        { env: buildEnvironment(), cwd: this.root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      const lines = createInterface({ input: child.stdout })
      let detail = '', outcome, startError
      lines.on('line', line => {
        const [phase, offset] = line.split(' ')
        if (phase === 'current' || phase === 'updated') { outcome = phase; return }
        this.buildStart = phase === 'build' ? Number(offset) : undefined
        this.job = { phase, busy: true, mode }
      })
      child.stderr.setEncoding('utf8').on('data', chunk => { detail = (detail + chunk).slice(-3000) })
      child.once('error', error => { startError = error })
      child.once('close', code => {
        lines.close()
        if (startError || code !== 0 || !outcome) reject(startError ?? new Error(detail.trim() || `Installation exited with code ${code}`))
        else resolve(outcome)
      })
    }).then(async outcome => {
      await onInstalled()
      this.job = { phase: outcome, busy: false, mode }
    }).catch(error => {
      this.job = { ...this.job, busy: false, error: error.message }
      throw error
    }).finally(() => { this.pending = undefined })
    return this.pending
  }
}

export function sourceSettings(input) {
  if (input?.source === 'local') {
    if (typeof input.path !== 'string' || !input.path.trim()) throw new TypeError('Enter the local SDK directory')
    return { source: 'local', path: resolve(input.path.trim()) }
  }
  if (!input || (input.source && input.source !== 'git') || typeof input.repository !== 'string'
      || typeof input.branch !== 'string' || !input.repository.trim() || !input.branch.trim()) {
    throw new TypeError('Enter a repository and branch')
  }
  return { source: 'git', repository: input.repository.trim(), branch: input.branch.trim() }
}
