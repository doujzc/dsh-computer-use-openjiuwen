import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { apply } from '../host.js'

test('the settings endpoint reports only current SwiftPM counts and retains the failed stage', {
  skip: process.platform !== 'darwin' && 'SwiftPM builds run on macOS',
}, async t => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-progress-'))
  const root = join(home, 'openjiuwen-computer-use')
  const previousHome = process.env.DSH_HOME
  const previousPath = process.env.PATH
  process.env.DSH_HOME = home
  process.env.PATH = home + ':' + previousPath
  const dispose = []
  t.after(async () => {
    await Promise.all(dispose.map(fn => fn()))
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    process.env.PATH = previousPath
    rmSync(home, { recursive: true, force: true })
  })

  const bin = join(home, 'dsh-runtimes', 'dsh-primary-runtime', 'dependencies', 'python', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'python3.12'), [
    '#!/bin/sh', "printf '[9/9] earlier command\\n' > sync.log",
    'echo build "$(wc -c < sync.log | tr -d \' \')"',
    'while [ ! -e finish ]; do sleep .05; done', 'echo "compiler stopped" >&2', 'exit 1',
  ].join('\n'), { mode: 0o755 })
  const routes = new Map()
  apply({
    tools: { register() { return () => {} } },
    inject(_, setup) { setup({ connection: { fetch: { register(route) { routes.set(route.path.split('/').pop(), route.fetch) } } } }) },
    on(name, fn) { if (name === 'dispose') dispose.push(fn) },
  })
  const status = async () => (await routes.get('status')()).json()
  async function until(predicate) {
    for (let i = 0; i < 150; i++) {
      const { job } = await status()
      if (predicate(job)) return job
      await delay(20)
    }
    assert.fail('sync did not reach the expected state')
  }
  const response = await routes.get('sync')(new Request('http://localhost/sync', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'git', repository: home, branch: 'test' }),
  }))
  assert.equal(response.status, 202)
  try {
    assert.deepEqual((await response.json()).settings, { source: 'git', repository: home, branch: 'test' })
    assert.deepEqual((await status()).settings, { source: 'git', repository: home, branch: 'test' })
    const job = await until(job => job.phase === 'build')
    assert.equal(job.tasks, undefined)
    const log = join(root, 'sync.log')
    appendFileSync(log, '[16 / 21]\n[31 / 101]\n[102/101]\n[44/')
    assert.deepEqual((await status()).job.tasks, { done: 31, total: 101 })
    appendFileSync(log, '101] computer-use-driver-product\n')
    assert.deepEqual((await status()).job.tasks, { done: 44, total: 101 })
    appendFileSync(log, 'warning\n'.repeat(5000))
    assert.deepEqual((await status()).job.tasks, { done: 44, total: 101 })
  } finally { writeFileSync(join(root, 'finish'), '') }
  const failed = await until(job => !job.busy)
  assert.equal(failed.phase, 'build')
  assert.match(failed.error, /compiler stopped/)
})
