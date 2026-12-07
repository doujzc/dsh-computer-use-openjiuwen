import assert from 'node:assert/strict'
import test from 'node:test'
import { Sessions } from '../sessions.js'
import catalog from '../builtin-tools.json' with { type: 'json' }

const use = catalog.find(tool => tool.name === 'computer_use')
const reset = catalog.find(tool => tool.name === 'computer_use_reset')
const invoke = (sessions, key, code, signal) => sessions.call(key, use, { title: 'Verify DSH plugin', code }, signal)

test('a cancelled queued action never dispatches when the first action finishes', async () => {
  const calls = []
  let release, entered
  const started = new Promise(resolve => { entered = resolve })
  const gate = new Promise(resolve => { release = resolve })
  const sessions = new Sessions(() => ({
    ready: Promise.resolve(), stop: async () => {},
    client: { callTool: async ({ arguments: input }) => {
      calls.push(input.code)
      entered()
      await gate
      return { content: [] }
    } },
  }))
  const pending = invoke(sessions, 'A', 'first')
  await started
  const controller = new AbortController()
  const cancelled = invoke(sessions, 'A', 'second', controller.signal)
  controller.abort(new Error('cancelled by the host'))
  await assert.rejects(cancelled, /cancelled by the host/)
  release()
  await pending
  await sessions.close()
  assert.deepEqual(calls, ['first'])
})

test('two DSH conversations use independent native SDK sessions', { skip: process.env.DSH_TEST_NATIVE !== '1' }, async t => {
  const sessions = new Sessions()
  t.after(() => sessions.close())
  const read = async (key, code) => {
    const result = await invoke(sessions, key, code)
    assert.ok(!result.isError, JSON.stringify(result.content))
    return result.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
  }
  assert.match(await read('A', "marker = 41\nprint('apps', isinstance(computer.list_apps(), list))"), /apps True/)
  assert.match(await read('B', "marker = 90\nprint('B', marker)"), /B 90/)
  assert.match(await read('A', "print('A', marker + 1)"), /A 42/)
  const clean = await sessions.call('A', reset, {})
  assert.ok(!clean.isError)
  assert.match(await read('A', "print('reset', 'marker' in globals())"), /reset False/)
  assert.match(await read('B', "print('B', marker)"), /B 90/)
})
