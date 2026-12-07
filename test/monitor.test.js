import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { OperationMonitor } from '../monitor.js'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-monitor-'))
  const errors = []
  const start = () => new OperationMonitor(root, {}, e => errors.push(e.message))
  t.after(() => { rmSync(root, { recursive: true, force: true }); assert.deepEqual(errors, []) })
  return start
}

const call = (id, name, code, time) => ({ type: 'tool/call', time, data: {
  callId: id, name, arguments: JSON.stringify({ title: name, code }),
} })
const result = (id, time, value) => ({ type: 'tool/result', time, data: {
  message: { toolCallId: id, content: [{ type: 'text', text: value }, { type: 'image', data: 'UNRELATED_IMAGE' }] },
} })

function archive(sessions) {
  return {
    list: async () => Object.entries(sessions).map(([id, events]) => ({ header: { id }, revision: events.length })),
    open: async (id, mode) => {
      assert.equal(mode, 'read')
      return { read: async (start, count) => ({ events: sessions[id].slice(start, start + count) }), close: async () => {} }
    },
  }
}

test('identical external IDs in two conversations retain their own worker and terminal outcome after restart', async t => {
  const start = fixture(t), first = start()
  const a = first.begin('a', 'same', { code: 'computer.read()' })
  const b = first.begin('b', 'same', { code: 'app.delegate(task)' })
  assert.notEqual(a, b)
  assert.equal(first.begin(Symbol('diagnostics'), 'id', {}), undefined)
  first.assign(a, 'worker-a')
  first.assign(b, 'worker-b')
  first.finish(a, { content: [{ type: 'text', text: 'done' }] })
  await first.close()
  const next = start()
  try {
    const states = next.database().prepare('SELECT session,state,detail,worker FROM calls ORDER BY session').all()
    assert.deepEqual(states.map(r => [r.session, r.state, r.detail, r.worker]),
      [['a','returned','done',null], ['b','unknown',null,null]])
    const c = next.begin('a', 'later', { code: 'retry()' })
    next.finish(c, null, new Error('SDK unavailable before launch'))
    assert.equal(next.db.prepare('SELECT state FROM calls WHERE id=?').get(c).state, 'not_started')
  } finally { await next.close() }
})

test('paged recovery imports only Computer Use, matches results by call ID and preserves live records', async t => {
  const monitor = fixture(t)()
  const padding = Array.from({length: 130}, (_, i) => call('f'+i, 'read_file', 'PRIVATE FILE', i))
  const events = { a: [...padding, call('one','computer_use','observed()',131), call('two','shell','PRIVATE SHELL',132),
    result('two',133,'PRIVATE OUTPUT'), {type:'session/title', time:134, data:{ title:'Example chat' }}],
    b: [call('one','computer_use','independent()',1), result('one',2,'from b')] }
  try {
    await monitor.history(archive(events))
    const db = monitor.db
    const rows = () => db.prepare('SELECT * FROM calls ORDER BY session').all()
    assert.deepEqual(rows().map(r=>[r.session,r.code,r.state]), [['a','observed()','unknown'],['b','independent()','returned']])
    assert.equal(db.prepare('SELECT title FROM titles WHERE session=?').get('a').title, 'Example chat')
    events.a.push(result('one',135,'legacy answer'))
    await monitor.history(archive(events))
    assert.equal(rows()[0].detail,'legacy answer')
    const id = monitor.begin('a','one',{ code:'observed()' })
    assert.equal(id, rows()[0].id)
    monitor.assign(id, 'w')
    monitor.finish(id, { _meta: {'computer-use': {progress: {completion: 'not_started'}}}, isError: true,
      content:[{type:'text',text:'live evidence'}] })
    events.a.push(call('three','write_file','PRIVATE EDIT',136))
    await Promise.all([monitor.history(archive(events)), monitor.history(archive(events))])
    assert.equal(rows().length,2)
    assert.equal(rows()[0].state, 'not_started')
    assert.equal(rows()[0].detail,'live evidence')
    assert.doesNotMatch(JSON.stringify(rows()), /PRIVATE|UNRELATED_IMAGE/)
  } finally { await monitor.close() }
})

test('native viewer handles Windows line endings, concurrent open requests and session names in Unicode', async t => {
  const monitor = fixture(t)()
  const emulateWindow = `
    process.stdout.write('ready\\r\\n')
    require('node:readline').createInterface({input: process.stdin}).on('line', line => {
      const {session, id} = JSON.parse(line)
      if (!['会议一','会议二'].includes(session)) process.exit(2)
      process.stdout.write('shown ' + id + '\\r\\n')
    })
  `
  monitor.python = { file: process.execPath, prefix: ['-e', emulateWindow, '--'] }
  try {
    await Promise.all([monitor.show('会议一','zh'), monitor.show('会议二','zh')])
    const viewer = monitor.viewer
    await monitor.show('会议一','zh')
    assert.equal(monitor.viewer, viewer)
    viewer.child.stdin.end()
    await viewer.exited
    await monitor.show('会议二','zh')
    assert.notEqual(monitor.viewer, viewer)
  } finally { await monitor.close() }
})
