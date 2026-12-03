import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import test from 'node:test'
import { firstFreshNativeFrame, Previews } from '../preview.js'
import { Sessions } from '../sessions.js'

function viewer(previews, key, frames = true) {
  const abort = new AbortController()
  const response = previews.response(key, frames, abort.signal)
  assert.equal(response.headers.get('content-type'), 'text/event-stream')
  const reader = response.body.getReader()
  return { close: () => abort.abort(), next: async () => {
    const { value, done } = await reader.read()
    return done ? null : JSON.parse(new TextDecoder().decode(value).trim().slice(6))
  } }
}

test('a running tool opens only its own preview and a later result cannot revive an ended turn', async () => {
  const ready = Promise.withResolvers(), done = Promise.withResolvers()
  const result = { content: [{ type: 'image', mimeType: 'image/png', data: 'YXNk' }] }
  const sessions = new Sessions(async () => ({ client: {
    async callTool() { ready.resolve(); return done.promise }, async close() {},
  } }))
  const a = viewer(sessions.previews, 'a'), b = viewer(sessions.previews, 'b')
  assert.equal((await a.next()).active, false)
  assert.equal((await b.next()).active, false)
  const call = sessions.call('a', '/sdk', { name: 'computer_use' }, { title: 'Read window' }, new AbortController().signal)
  await ready.promise
  assert.equal((await a.next()).title, 'Read window')
  sessions.previews.end('a')
  assert.equal((await a.next()).active, false)
  done.resolve(result)
  assert.equal(await call, result)
  const late = viewer(sessions.previews, 'a')
  assert.equal((await late.next()).active, false)
  await sessions.close()
  assert.equal(await b.next(), null)
  assert.equal(await late.next(), null)
})

test('result screenshots survive between calls and are replayed to a new viewer until reset', async () => {
  const previews = new Previews(), client = {}
  const a = viewer(previews, 'a')
  await a.next()
  const state = previews.begin('a', client, 'Inspect')
  await a.next()
  const content = [{ type: 'image', mimeType: 'image/png', data: 'Rmlyc3Q=' }, { type: 'image', mimeType: 'image/png', data: 'TGFzdA==' }]
  previews.result('a', state, { content })
  assert.equal((await a.next()).image.data, content[1].data)
  previews.begin('a', client, 'Next operation')
  assert.deepEqual(await a.next(), { active: true, title: 'Next operation', snapshot: true })
  const compact = viewer(previews, 'a', false)
  assert.ok(!(await compact.next()).image)
  const restored = viewer(previews, 'a')
  assert.equal((await restored.next()).image.data, content[1].data)
  previews.notice('a', client, { kind: 'reset' })
  assert.equal((await a.next()).active, false)
  previews.close()
})

test('a co-located SDK produces live frames before tool completion and stops when the viewer leaves', { timeout: 5000 }, async t => {
  const previews = new Previews(), connected = Promise.withResolvers(), disconnected = Promise.withResolvers()
  const server = createServer((req, res) => {
    assert.equal(req.url, '/view/fixture')
    res.writeHead(200, { 'content-type': 'application/x-ndjson' })
    res.write(JSON.stringify({ available: true, name: 'Fixture', image: 'cGl4ZWxz' }) + '\n')
    req.on('close', () => disconnected.resolve())
    connected.resolve()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { previews.close(); server.closeAllConnections(); server.close() })
  let reads = 0
  const client = {
    getServerCapabilities: () => ({ resources: {}, experimental: { 'computer-use-preview': { version: 2 } } }),
    async readResource({ uri }) {
      assert.equal(uri, 'computer-use-preview://session/source')
      reads++
      return { contents: [{ text: JSON.stringify({ url: 'http://127.0.0.1:' + server.address().port + '/view/fixture' }) }] }
    },
  }
  previews.begin('a', client, 'Read')
  assert.equal(reads, 0)
  const compact = viewer(previews, 'a', false)
  await compact.next()
  assert.equal(reads, 0)
  const a = viewer(previews, 'a')
  await a.next()
  await connected.promise
  const frame = (await a.next()).image
  assert.deepEqual(frame, { name: 'Fixture', mimeType: 'image/jpeg', data: 'cGl4ZWxz' })
  a.close()
  await disconnected.promise
  compact.close()
})

test('screenshots resume when the SDK loses its live target', async t => {
  const previews = new Previews(), client = {}
  t.after(() => previews.close())
  const a = viewer(previews, 'a')
  await a.next()
  const state = previews.begin('a', client, 'Read')
  await a.next()
  previews.notice('a', client, { kind: 'frame', name: 'First', png: 'Zmlyc3Q=' })
  assert.equal((await a.next()).image.name, 'First')
  previews.notice('a', client, { kind: 'frame', png: null })
  previews.result('a', state, { content: [{ type: 'image', mimeType: 'image/png', data: 'bmV4dA==' }] })
  const latest = viewer(previews, 'a')
  assert.equal((await latest.next()).image.data, 'bmV4dA==')
})

async function diagnosticFeed(t, frames) {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' })
    res.end(frames.map(frame => JSON.stringify(frame) + '\n').join(''))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  return { async readResource() {
    return { contents: [{ text: JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/view/probe` }) }] }
  } }
}

test('diagnostics require a new frame from the selected source on the live media feed', async t => {
  const snapshot = { name: 'App', available: true, generation: 2, sequence: 4, image: 'cached' }
  const client = await diagnosticFeed(t, [
    snapshot,
    { ...snapshot, sequence: 5, generation: 1, image: 'old producer' },
    { ...snapshot, sequence: 6, name: 'Previous app', image: 'wrong app' },
    { ...snapshot, sequence: 6, image: 'replay' },
    { ...snapshot, sequence: 7, available: false, image: null },
    { ...snapshot, sequence: 8, image: 'fresh pixels' },
  ])
  assert.equal(await firstFreshNativeFrame(client, 'App', AbortSignal.timeout(2000)), 'fresh pixels')
})

test('a retained frame on a newly opened stream cannot pass the preview check', async t => {
  const client = await diagnosticFeed(t, [{ name: 'App', available: true, generation: 1, sequence: 29, image: 'cached' }])
  await assert.rejects(firstFreshNativeFrame(client, 'App', AbortSignal.timeout(2000)), /No new live frame/)
})

test('canceling a stationary preview closes the scoped viewer', async t => {
  const connected = Promise.withResolvers(), disconnected = Promise.withResolvers()
  const server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/x-ndjson' })
    res.write('{"name":"App","available":true,"generation":1,"sequence":2,"image":"retained"}\n')
    req.on('close', disconnected.resolve)
    connected.resolve()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const client = { async readResource() {
    return { contents: [{ text: JSON.stringify({ url: `http://127.0.0.1:${server.address().port}/view/static` }) }] }
  } }
  const abort = new AbortController()
  const read = firstFreshNativeFrame(client, 'App', abort.signal)
  await connected.promise
  abort.abort()
  await assert.rejects(read, { name: 'AbortError' })
  await disconnected.promise
})
