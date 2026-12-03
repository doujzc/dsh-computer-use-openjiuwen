import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import { apply } from '../host.js'

test('Compile registration follows the persisted switch and the installed SDK capability', async t => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-compile-')), previous = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const root = join(home, 'openjiuwen-computer-use')
  const module = join(root, 'releases', 'fixture', 'computer_use_agent', 'compile')
  mkdirSync(module, { recursive: true })
  writeFileSync(join(module, 'compiler.py'), '')
  writeFileSync(join(root, 'active.json'), JSON.stringify({ directory: 'fixture', tools: [] }))
  const tools = new Set(), routes = new Map()
  let dispose
  const start = () => apply({
    tools: { register(tool) { tools.add(tool.name); return () => tools.delete(tool.name) } },
    inject(_, fn) { fn({ connection: { fetch: { register(r) { routes.set(r.path.split('/').pop(), r.fetch) } } } }) },
    on(event, fn) { if (event === 'dispose') dispose = fn },
  })
  t.after(async () => {
    await dispose()
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    rmSync(home, { recursive: true, force: true })
  })
  const save = async body => (await routes.get('compile')(new Request('http://localhost', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }))).json()
  start()
  assert.equal(tools.size, 0)
  await save({ action: 'toggle', enabled: true })
  assert.deepEqual([...tools].sort(), ['compile_task', 'list_compiled', 'run_compiled'])
  assert.deepEqual((await save({ action: 'package', id: 'calculator', enabled: false })).packages, ['calculator'])
  await dispose(); start()
  assert.ok(tools.has('run_compiled'))
  const status = await (await routes.get('status')()).json()
  assert.deepEqual(status.compile.packages, ['calculator'])
  await save({ action: 'toggle', enabled: false })
  assert.equal(tools.size, 0)
})
