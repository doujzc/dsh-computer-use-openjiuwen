import assert from 'node:assert/strict'
import test from 'node:test'
import { Sessions } from '../sessions.js'

const tool = { name: 'computer_use' }
const signal = new AbortController().signal

function setup(run) {
  const events = []
  let number = 0
  const sessions = new Sessions(async checkout => {
    const label = checkout + ++number
    events.push('open ' + label)
    return { client: {
      async callTool({ arguments: args }) {
        events.push('call ' + label + ' ' + args.code)
        return run ? run(args.code) : args.code
      },
      async close() { events.push('close ' + label) },
    } }
  })
  return { events, sessions }
}

test('keeps the Python session for one conversation and isolates other conversations', async () => {
  const { sessions, events } = setup()
  await sessions.call('a', 'v', tool, { code: 'a1' }, signal)
  await sessions.call('b', 'v', tool, { code: 'b1' }, signal)
  await sessions.call('a', 'v', tool, { code: 'a2' }, signal)
  await sessions.release('a')
  assert.deepEqual(events, ['open v1', 'call v1 a1', 'open v2', 'call v2 b1', 'call v1 a2', 'close v1'])
  await sessions.close()
  assert.equal(events.at(-1), 'close v2')
})

test('finishes an in-flight instruction exactly once before changing SDKs', async () => {
  const began = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const { sessions, events } = setup(code => {
    if (code === 'click') { began.resolve(); return finish.promise }
  })
  const click = sessions.call('a', 'old', tool, { code: 'click' }, signal)
  await began.promise
  const read = sessions.call('a', 'new', tool, { code: 'read' }, signal)
  assert.deepEqual(events, ['open old1', 'call old1 click'])
  finish.resolve()
  await Promise.all([click, read])
  assert.deepEqual(events, ['open old1', 'call old1 click', 'close old1', 'open new2', 'call new2 read'])
  await sessions.close()
})

test('does not replay an error or dispatch a canceled queued call', async () => {
  const { sessions, events } = setup(code => { if (code === 'click') throw new Error('connection lost') })
  await assert.rejects(sessions.call('a', 'v', tool, { code: 'click' }, signal), /connection lost/)
  await assert.rejects(sessions.call('a', 'v', tool, { code: 'write' }, AbortSignal.abort()))
  await sessions.call('a', 'v', tool, { code: 'read' }, signal)
  assert.deepEqual(events, ['open v1', 'call v1 click', 'call v1 read'])
  await sessions.close()
})

test('reset interrupts a hung write and drops its queued successor before reopening', async () => {
  const entered = Promise.withResolvers()
  const { sessions, events } = setup(code => {
    if (code === 'click') { entered.resolve(); return new Promise(() => {}) }
    return code
  })
  const click = sessions.call('a', 'v', tool, { code: 'click' }, signal)
  await entered.promise
  const queued = sessions.call('a', 'v', tool, { code: 'type' }, signal)
  const dropped = Promise.all([click, queued].map(call => assert.rejects(call, /reset/)))
  const reset = sessions.reset()
  const after = sessions.call('a', 'v', tool, { code: 'read' }, signal)
  await Promise.all([dropped, reset])
  assert.equal(await after, 'read')
  assert.deepEqual(events, ['open v1', 'call v1 click', 'close v1', 'open v2', 'call v2 read'])
  await sessions.close()
})

test('a reset racing the initial handshake closes the late connection without dispatch', async () => {
  const opened = Promise.withResolvers(), finish = Promise.withResolvers()
  const events = []
  const sessions = new Sessions(async () => {
    opened.resolve()
    await finish.promise
    return { client: {
      async callTool() { events.push('call') }, async close() { events.push('closed') },
    } }
  })
  const call = sessions.call('a', 'v', tool, { code: 'write' }, signal)
  await opened.promise
  const dropped = assert.rejects(call, /reset/)
  await sessions.reset()
  await dropped
  finish.resolve()
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(events, ['closed'])
  await sessions.close()
})

test('a failed MCP handshake can reopen on the next instruction', async () => {
  let opens = 0
  const sessions = new Sessions(async (checkout, key, previews, decisions, { adopt }) => {
    const connection = { client: { async close() {}, async callTool() { return opens } } }
    adopt(connection)
    if (++opens === 1) throw new Error('initialize failed')
    return connection
  })
  await assert.rejects(sessions.call('a', 'v', tool, {}, signal), /initialize failed/)
  assert.equal(await sessions.call('a', 'v', tool, {}, signal), 2)
  await sessions.close()
})

test('diagnostics reuse the active MCP and otherwise close a private connection', async () => {
  const { sessions, events } = setup()
  const inspect = ({ key, client }) => client.callTool({ arguments: { code: String(key) } })
  await sessions.call('a', 'v', tool, { code: 'click' }, signal)
  await sessions.diagnose('missing', 'v', signal, inspect)
  await sessions.diagnose('missing', 'other', signal, inspect)
  assert.deepEqual(events, ['open v1', 'call v1 click', 'call v1 a', 'open other2',
    'call other2 Symbol(SDK diagnostics)', 'close other2'])
  await sessions.close()
})

test('a native-cleanup-pending result stays visible and reset starts a fresh namespace', async () => {
  let opens = 0
  const calls = []
  const sessions = new Sessions(async () => {
    const id = ++opens
    return { client: { close: async () => {}, async callTool({ arguments: { code } }) {
      calls.push([id, code])
      return id === 1
        ? { isError: true, content: [{ type: 'text', text: 'Native cleanup: pending. Code execution: not started.' }] }
        : { content: [{ type: 'text', text: '42' }] }
    } } }
  })
  assert.match((await sessions.call('a', 'sdk', tool, { code: 'lost' }, signal)).content[0].text, /Native cleanup: pending/)
  await sessions.reset()
  assert.equal((await sessions.call('a', 'sdk', tool, { code: 'answer' }, signal)).content[0].text, '42')
  assert.deepEqual(calls, [[1, 'lost'], [2, 'answer']])
  await sessions.close()
})
