import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'
import metadata from './package.json' with { type: 'json' }
import { Previews } from './preview.js'

const directory = dirname(fileURLToPath(import.meta.url))

function start(key, previews) {
  const uv = { 'darwin-arm64': 'darwin-arm64/uv', 'win32-x64': 'win32-x64/uv.exe' }[process.platform + '-' + process.arch]
  if (!uv) throw new Error('Computer Use requires macOS on Apple Silicon or Windows x64.')
  const client = new Client({ name: metadata.name, version: metadata.version }, {
    capabilities: { experimental: { 'computer-use-preview': { version: 2 } } },
  })
  const transport = new StdioClientTransport({
    command: join(directory, 'bin', uv), cwd: directory,
    args: ['run', '--no-config', '--no-project', '--managed-python', '--script', join(directory, 'desktop.py'), '--agent-display-name', 'DSH'],
    env: { ...scrubbedParentEnv(), COMPUTER_USE_PREVIEW_LOCAL_MEDIA: '1' }, stderr: 'inherit',
  })
  const connection = { client, closed: false, ready: null, stop: () => transport.close() }
  client.fallbackNotificationHandler = async notice => {
    if (notice.method === 'notifications/computer-use/preview') previews.notice(key, client, notice.params)
  }
  client.onclose = () => { connection.closed = true; previews.end(key, client) }
  connection.ready = client.connect(transport, { timeout: 180000 })
  return connection
}

export class Sessions {
  entries = new Map()
  previews = new Previews()
  stopped = false

  constructor(open = start) { this.open = open }

  async call(key, tool, args, signal) {
    if (this.stopped) throw new Error('Computer Use stopped.')
    signal?.throwIfAborted()
    let entry = this.entries.get(key)
    if (!entry) {
      entry = { tail: Promise.resolve(), lifetime: new AbortController(), connection: null }
      this.entries.set(key, entry)
    }
    const active = signal ? AbortSignal.any([signal, entry.lifetime.signal]) : entry.lifetime.signal
    const work = entry.tail.then(async () => {
      active.throwIfAborted()
      if (!entry.connection || entry.connection.closed) entry.connection = this.open(key, this.previews)
      const connection = entry.connection
      try {
        await connection.ready
      } catch (error) {
        if (entry.connection === connection) entry.connection = null
        await connection.stop()
        throw error
      }
      active.throwIfAborted()
      if (tool.name === 'computer_use_reset') this.previews.end(key)
      const view = tool.name === 'computer_use' ? this.previews.begin(key, connection.client, args.title) : null
      const result = await connection.client.callTool(
        { name: tool.name, arguments: args }, { signal: active, timeout: 180000, toolDefinition: tool },
      )
      this.previews.result(key, view, result)
      return result
    })
    entry.tail = work.catch(() => {})
    // A cancelled call can return while waiting for the previous tool or first download.
    return new Promise((resolve, reject) => {
      const cancel = () => reject(active.reason)
      active.addEventListener('abort', cancel, { once: true })
      if (active.aborted) cancel()
      work.then(resolve, reject).finally(() => active.removeEventListener('abort', cancel))
    })
  }

  async release(key) {
    const entry = this.entries.get(key)
    if (!entry) return
    this.entries.delete(key)
    entry.lifetime.abort(new Error('The DSH conversation ended.'))
    this.previews.end(key, entry.connection?.client)
    await entry.connection?.stop()
    await entry.tail
  }

  async close() {
    this.stopped = true
    await Promise.all([...this.entries.keys()].map(key => this.release(key)))
    this.previews.close()
  }
}
