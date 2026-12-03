import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { runDiagnostics } from '../health.js'
import { Sessions } from '../sessions.js'

const tool = { name: 'computer_use' }

test('diagnostics borrow the conversation and report AX, screenshot and live preview independently', async t => {
  const requests = []
  let opened = 0, closed = 0
  const sessions = new Sessions(async () => {
    opened++
    return { client: {
      async callTool({ arguments: { code } }) {
        if (code === 'agent instruction') return { content: [{ type: 'image', mimeType: 'image/png', data: 'cached' }] }
        const { marker, request } = runInNewContext(code, { computer: {}, print() {}, exec: (_source, scope) => scope })
        const input = JSON.parse(request)
        requests.push(input)
        const value = { connect: 'ready', choose: { app: 17, window: 3, previewName: 'Fixture' },
          accessibility: null, screenshot: true }[input.operation]
        return { content: [{ type: 'text', text: marker + JSON.stringify(value) }] }
      },
      readResource: async () => ({ contents: [{ text: '{"url":null}' }] }),
      async close() { closed++ },
    } }
  })
  t.after(() => sessions.close())
  const signal = new AbortController().signal
  await sessions.call('chat', '/unused-checkout', tool, { code: 'agent instruction' }, signal)
  const { checks } = await runDiagnostics(sessions, 'chat', '/unused-checkout', [tool], signal)
  assert.deepEqual(checks.map(({ id, ok }) => [id, ok]), [
    ['mcp', true], ['accessibility', false], ['screenshot', false], ['preview', false],
  ])
  assert.match(checks[1].detail, /No captured accessibility node/)
  assert.match(checks[2].detail, /No image bytes/)
  assert.match(checks[3].detail, /No new live frame/)
  assert.ok(checks.every(check => Number.isInteger(check.durationMs) && check.durationMs >= 0))
  assert.deepEqual(requests.map(item => item.operation), ['connect', 'choose', 'accessibility', 'screenshot'])
  assert.deepEqual(requests[2].target, requests[3].target)
  assert.deepEqual([opened, closed], [1, 0])
})

test('an inaccessible window still permits an independent desktop screenshot attempt', async t => {
  let desktop = false
  const sessions = new Sessions(async () => ({ client: {
    async callTool({ arguments: { code } }) {
      const { marker, request } = runInNewContext(code, { computer: {}, print() {}, exec: (_source, scope) => scope })
      const step = JSON.parse(request)
      if (step.operation === 'choose') return { isError: true, content: [{
        type: 'text', text: 'ComputerUseError: No visible window\nEffect: none',
      }] }
      if (step.operation === 'screenshot') desktop = step.target === null
      return { content: [{ type: 'text', text: marker + JSON.stringify(step.operation === 'connect' ? 'ready' : true) }] }
    },
    async close() {},
  } }))
  t.after(() => sessions.close())
  const { checks } = await runDiagnostics(sessions, undefined, '/sdk', [tool])
  assert.equal(desktop, true)
  assert.equal(checks[0].ok, true)
  assert.match(checks[1].detail, /No visible window/)
  assert.match(checks[3].detail, /No visible window/)
})
