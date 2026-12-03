import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate as tick } from 'node:timers/promises'
import test from 'node:test'
import catalog from '../builtin-tools.json' with { type: 'json' }
import pin from '../runtime-release.json' with { type: 'json' }
import { apply } from '../host.js'
import { RuntimeInstaller } from '../runtime-host.js'
import { Sessions } from '../sessions.js'

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'dsh-plugin-host-'))
  const original = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const root = join(home, 'openjiuwen-computer-use'), tools = new Map(), routes = new Map()
  let close
  apply({ tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    inject(names, setup) { if (names.includes('connection')) setup({ connection: { fetch: {
      register(r) { routes.set(r.path.split('/').at(-1), r.fetch) },
    } } }) },
    on(event, fn) { if (event === 'dispose') close = fn },
  })
  t.after(async () => {
    await close()
    if (original === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = original
    rmSync(home, { recursive: true, force: true })
  })
  function activate(mode, directory) {
    const temp = join(root, 'active.tmp')
    writeFileSync(temp, JSON.stringify({ mode, directory, commit: mode === 'builtin' ? pin.commit : 'fixture', tools: catalog,
      fingerprint: pin.assets[process.platform + '-' + process.arch]?.sha256,
      repository: mode === 'local' ? '/local' : 'public', capabilities: { compile: false, decisions: false } }))
    renameSync(temp, join(root, 'active.json'))
  }
  const post = (name, data) => routes.get(name)(new Request('http://localhost/' + name, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }))
  const call = (signal, id = 'chat') => tools.get('computer_use').execute({ code: 'print(1)' }, { signal, agent: { session: { id } } })
  return { root, tools, post, call, activate }
}

test('a clean install exposes the pinned SDK to the model and shares first-use preparation across chats', async t => {
  const f = fixture(t)
  let starts = 0, finishInstall
  t.mock.method(RuntimeInstaller.prototype, 'start', function (settings, installed) {
    starts++
    assert.deepEqual(settings, { source: 'builtin', firstUse: true })
    this.pending = new Promise(resolve => { finishInstall = resolve }).then(() => { f.activate('builtin', 'fixed'); return installed() })
    return this.pending
  })
  t.mock.method(Sessions.prototype, 'call', async (key, directory, tool) => {
    assert.equal(key, 'second')
    assert.equal(directory, join(f.root, 'releases', 'fixed'))
    assert.equal(tool.description, catalog[0].description)
    return { content: [{ type: 'text', text: '1' }] }
  })
  assert.deepEqual([...f.tools.keys()], ['computer_use', 'computer_use_reset'])
  assert.equal(starts, 0)
  const abort = new AbortController()
  const cancelled = assert.rejects(f.call(abort.signal, 'first'), /aborted/i)
  const surviving = f.call(new AbortController().signal, 'second')
  abort.abort()
  await cancelled
  finishInstall()
  assert.deepEqual((await surviving).content, [{ type: 'text', text: '1' }])
  assert.equal(starts, 1)
})

test('selecting a source switches all chats, and reset preserves the selected SDK for the next call', async t => {
  const f = fixture(t), called = [], resets = []
  t.mock.method(Sessions.prototype, 'reset', async ({ ownedOnly }) => { resets.push(ownedOnly) })
  t.mock.method(Sessions.prototype, 'call', async (id, directory) => {
    called.push([id, directory.split(/[\\/]/).at(-1)])
    return { content: [] }
  })
  let installed
  t.mock.method(RuntimeInstaller.prototype, 'start', function (settings, commit) {
    this.job = { phase: 'check', busy: true, mode: settings.source }
    installed = this.pending = tick().then(() => { f.activate(settings.source, settings.source); return commit() }).finally(() => {
      this.job = { phase: 'updated', busy: false, mode: settings.source }
      this.pending = undefined
    })
    return installed
  })
  const signal = new AbortController().signal
  await f.call(signal, 'A')
  assert.equal((await f.post('sync', { source: 'local', path: '/local' })).status, 202)
  await installed
  await f.call(signal, 'A')
  await f.call(signal, 'B')
  const path = join(f.root, 'active.json'), before = readFileSync(path, 'utf8')
  assert.equal((await f.post('reset', {})).status, 200)
  assert.equal(readFileSync(path, 'utf8'), before)
  await f.call(signal, 'B')
  assert.equal((await f.post('restore', {})).status, 202)
  await installed
  await f.call(signal, 'B')
  assert.deepEqual(called, [['A', 'builtin'], ['A', 'local'], ['B', 'local'], ['B', 'local'], ['B', 'builtin']])
  assert.deepEqual(resets, [true, false, true])
})
