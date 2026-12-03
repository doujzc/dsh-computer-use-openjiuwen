import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply } from '../host.js'

test('checking the selected branch reports a changed tip without touching the installed SDK', async t => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-tip-'))
  const root = join(home, 'openjiuwen-computer-use'), repository = join(home, 'repo')
  const previousHome = process.env.DSH_HOME, gitCount = process.env.GIT_CONFIG_COUNT
  process.env.DSH_HOME = home
  // Use the fixture's Git configuration regardless of the test runner's overrides.
  process.env.GIT_CONFIG_COUNT = '0'
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgSign=false', ...args], { cwd: repository, encoding: 'utf8' }).trim()
  let checkRoute, close
  t.after(async () => {
    await close?.()
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    if (gitCount === undefined) delete process.env.GIT_CONFIG_COUNT
    else process.env.GIT_CONFIG_COUNT = gitCount
    rmSync(home, { recursive: true, force: true })
  })
  const open = () => apply({
    tools: { register() { return () => {} } },
    inject(_, setup) { setup({ connection: { fetch: { register(route) {
      if (route.path.endsWith('/check')) checkRoute = route.fetch
    } } } }) },
    on(name, fn) { if (name === 'dispose') close = fn },
  })
  async function check(source = repository) {
    // DSH redacts indexed Git keys while the count can survive its environment filter.
    process.env.GIT_CONFIG_COUNT = '2'
    const response = await checkRoute(new Request('http://localhost/check', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ repository: source, branch: 'feature/preview' }) }))
    process.env.GIT_CONFIG_COUNT = '0'
    assert.equal(response.status, 200, await response.clone().text())
    return response.json()
  }
  mkdirSync(repository)
  git('init', '-q', '-b', 'feature/preview')
  git('commit', '-qm', 'first', '--allow-empty')
  const first = git('rev-parse', 'HEAD')
  open()
  assert.equal((await check()).comparison, 'uninstalled')
  assert.deepEqual(readdirSync(root), [])
  await close()

  const manifest = JSON.stringify({ repository, branch: 'feature/preview', commit: first, directory: 'installed', tools: [] })
  writeFileSync(join(root, 'active.json'), manifest)
  open()
  assert.equal((await check()).comparison, 'current')
  git('commit', '-qm', 'next', '--allow-empty')
  assert.deepEqual(await check(), { repository, branch: 'feature/preview', commit: git('rev-parse', 'HEAD'), comparison: 'available' })
  const mirror = join(home, 'mirror')
  git('clone', '--quiet', '--bare', repository, mirror)
  assert.equal((await check(mirror)).comparison, 'differentSource')
  assert.deepEqual(readdirSync(root), ['active.json'])
  assert.equal(readFileSync(join(root, 'active.json'), 'utf8'), manifest)
})
