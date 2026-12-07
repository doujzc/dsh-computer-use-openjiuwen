import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'

const viewerScript = fileURLToPath(new URL('./monitor_window.py', import.meta.url))
const schema = new URL('./monitor.sql', import.meta.url)
const now = Date.now
const text = (v, limit) => typeof v === 'string' ? v.slice(0, limit) : ''
const resultText = blocks => (Array.isArray(blocks) ? blocks : []).filter(b => b?.type === 'text')
  .map(b => text(b.text, 4096)).join('\n').slice(0, 4096)

// The host owns call boundaries. Only an assigned SDK worker can add its operations.
// The viewer reads the same WAL snapshot without holding a lock on the tool.
export class OperationMonitor {
  constructor(root, python, warn = () => {}) {
    this.directory = join(root, 'monitor')
    this.path = join(this.directory, 'operations.sqlite3')
    this.python = python
    this.warn = warn
    this.pending = new Set()
  }

  database() {
    if (this.db) return this.db
    mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(this.path)
    try {
      if (process.platform !== 'win32') chmodSync(this.path, 0o600)
      db.exec('PRAGMA busy_timeout=150; PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;')
      db.exec(readFileSync(schema, 'utf8'))
      for (const { pid } of db.prepare('SELECT DISTINCT pid FROM calls WHERE ended IS NULL AND pid IS NOT NULL').all()) {
        try { process.kill(pid, 0) } catch (e) {
          if (e.code === 'ESRCH') db.prepare(`UPDATE calls SET state=CASE state WHEN 'preparing' THEN 'not_started' ELSE 'unknown' END,
            ended=?,worker=NULL WHERE pid=? AND ended IS NULL`).run(now(), pid)
        }
      }
      this.db = db
      return db
    } catch (e) { db.close(); throw e }
  }

  begin(session, external, args) {
    if (typeof session !== 'string') return
    try {
      const row = this.database().prepare(`INSERT INTO calls(id,session,external,title,code,started,state,pid)
        VALUES(?,?,?,?,?,?,'preparing',?) ON CONFLICT(session,external) DO UPDATE SET
        title=excluded.title,code=excluded.code,started=excluded.started,pid=excluded.pid,state='preparing',ended=NULL,detail=NULL
        WHERE calls.pid IS NULL RETURNING id`).get(randomUUID(), session, external ?? null, text(args.title, 512),
        typeof args.code === 'string' ? args.code : '', now(), process.pid)
      if (row) this.pending.add(row.id)
      return row?.id
    } catch (e) { this.warn(e) }
  }

  assign(id, worker) {
    if (!id) return
    try {
      this.db.prepare("UPDATE calls SET worker=NULL WHERE worker=? AND id<>?").run(worker ?? null, id)
      this.db.prepare("UPDATE calls SET worker=?,state='running' WHERE id=?").run(worker ?? null, id)
    } catch (e) { this.warn(e) }
  }

  unassign(id) {
    if (!id) return
    try { this.db.prepare('UPDATE calls SET worker=NULL WHERE id=? AND worker IS NOT NULL').run(id) }
    catch (e) { this.warn(e) }
  }

  finish(id, result, error) {
    if (!id) return
    try {
      const meta = result?._meta?.['computer-use']
      const detail = error ? text(error.message, 4096) : resultText(result?.content)
      const completion = meta?.progress?.completion
      const state = completion === 'not_started' ? 'not_started'
        : error || completion === 'unknown' ? 'unknown' : result?.isError ? 'failed' : 'returned'
      this.db.prepare(`UPDATE calls SET state=CASE WHEN state='preparing' AND ? THEN 'not_started' ELSE ? END,
        ended=?,detail=?,worker=NULL WHERE id=?`).run(error ? 1 : 0, state, now(), detail, id)
      this.pending.delete(id)
    } catch (e) { this.warn(e) }
  }

  // Read only DSH's persisted, named tool calls. Older result projections may
  // contain just model-visible text; retain that evidence at call granularity.
  async history(store) {
    if (!store || this.closed) return
    if (this.importing) return this.importing
    this.importing = this.readHistory(store).catch(e => this.warn(e)).finally(() => { this.importing = null })
    return this.importing
  }

  async readHistory(store) {
    const db = this.database()
    for (const snapshot of await store.list()) {
      if (this.closed) return
      const session = snapshot.header.id, revision = JSON.stringify(snapshot.revision) ?? ''
      if (revision && db.prepare('SELECT revision FROM imported WHERE session=?').get(session)?.revision === revision) continue
      let handle
      try {
        handle = await store.open(session, 'read')
        const calls = new Map()
        let title
        for (let offset = 0;;) {
          const slice = await handle.read(offset, 128)
          if (this.closed) return
          const events = Array.isArray(slice) ? slice : slice.events
          for (const { type, data, time } of events) {
            if (type === 'session/title') {
              title = text(data.title, 512)
            } else if (type === 'tool/call' && data.name === 'computer_use') {
              let args
              try { args = typeof data.arguments === 'string' ? JSON.parse(data.arguments) : data.arguments } catch { continue }
              if (typeof args?.code !== 'string') continue
              calls.set(data.callId, { title: text(args.title, 512), code: args.code, started: time })
            } else if (type === 'tool/result') {
              const entry = calls.get(data.message?.toolCallId)
              if (entry) Object.assign(entry, { ended: time, state: data.message.isError ? 'failed' : 'returned', detail: resultText(data.message.content) })
            }
          }
          offset += events.length
          if (events.length < 128) break
          await new Promise(resolve => setImmediate(resolve))
        }
        db.exec('BEGIN IMMEDIATE')
        try {
          const insert = db.prepare(`INSERT INTO calls(id,session,external,title,code,started,ended,state,detail)
            VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(session,external) DO UPDATE SET ended=excluded.ended,
            state=excluded.state,detail=excluded.detail WHERE calls.pid IS NULL`)
          for (const [external, c] of calls) insert.run(randomUUID(), session, external, c.title, c.code, c.started, c.ended ?? null, c.state ?? 'unknown', c.detail ?? '')
          if (calls.size && title) db.prepare('INSERT OR REPLACE INTO titles VALUES(?,?)').run(session, title)
          db.prepare('INSERT OR REPLACE INTO imported VALUES(?,?)').run(session, revision)
          db.exec('COMMIT')
        } catch (e) { db.exec('ROLLBACK'); throw e }
      } catch (e) { this.warn(e) } finally { if (handle) await handle.close().catch(e => this.warn(e)) }
    }
  }

  startViewer(language) {
    const child = spawn(this.python.file, [...this.python.prefix, '-I', viewerScript, this.path, language], {
      env: scrubbedParentEnv(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    })
    const viewer = { child, pending: new Map(), exited: new Promise(resolve => child.once('close', resolve)) }
    let detail = ''
    child.stderr.setEncoding('utf8').on('data', data => { detail = (detail + data).slice(-1000) })
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    viewer.ready = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { reject(new Error('The monitor window did not open')); child.kill() }, 12000)
      lines.on('line', line => {
        if (line === 'ready') { clearTimeout(timeout); resolve() }
        else if (line.startsWith('shown ')) viewer.pending.get(line.slice(6))?.()
      })
      const stopped = error => {
        clearTimeout(timeout)
        if (this.viewer === viewer) this.viewer = null
        const reason = error instanceof Error ? error : new Error(detail.trim() || 'The monitor window closed')
        reject(reason)
        for (const finish of viewer.pending.values()) finish(reason)
      }
      child.once('error', stopped)
      child.once('close', stopped)
      child.stdin.on('error', stopped)
    })
    return viewer
  }

  async show(session, language) {
    this.database()
    const viewer = this.viewer ??= this.startViewer(language)
    await viewer.ready
    const id = randomUUID()
    await new Promise((resolve, reject) => {
      const finish = error => {
        clearTimeout(timer)
        viewer.pending.delete(id)
        if (error) reject(error)
        else resolve()
      }
      const timer = setTimeout(() => finish(new Error('The monitor window did not respond')), 5000)
      viewer.pending.set(id, finish)
      viewer.child.stdin.write(JSON.stringify({ id, show: true, session }) + '\n', error => { if (error) finish(error) })
    })
  }

  async close() {
    this.closed = true
    if (this.viewer) {
      const viewer = this.viewer
      viewer.child.stdin.end()
      const timer = setTimeout(() => viewer.child.kill(), 1800)
      try { await viewer.exited } finally { clearTimeout(timer) }
    }
    await this.importing
    if (this.pending.size) {
      const end = this.db.prepare(`UPDATE calls SET state=CASE state WHEN 'preparing' THEN 'not_started' ELSE 'unknown' END,
        ended=?,worker=NULL WHERE id=? AND ended IS NULL`)
      for (const id of this.pending) end.run(now(), id)
    }
    this.db?.close()
  }
}
