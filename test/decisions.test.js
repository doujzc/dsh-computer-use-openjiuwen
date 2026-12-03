import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { decisionsEnvironment, loadConfig, publicConfig, saveConfig } from '../decisions.js'

test('Decisions persists the SDK settings and keeps keys scoped to the configured endpoint', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-decisions-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'config.json')
  const off = loadConfig(file)
  assert.deepEqual(decisionsEnvironment({ COMPUTER_USE_DECISIONS_PROVIDER: 'chat' }, off), {})
  const on = saveConfig(file, { ...off, enabled: true, endpoint: 'http://localhost/chat', model: 'fixture', apiKey: 'secret' }, off)
  assert.equal(publicConfig(on).apiKey, undefined)
  assert.equal(publicConfig(on).hasKey, true)
  assert.equal(saveConfig(file, publicConfig(on), on), on)
  assert.deepEqual(decisionsEnvironment({}, loadConfig(file)), {
    COMPUTER_USE_DECISIONS_URL: on.endpoint, COMPUTER_USE_DECISIONS_MODEL: 'fixture',
    COMPUTER_USE_DECISIONS_PROVIDER: 'chat', COMPUTER_USE_DECISIONS_API_KEY: 'secret',
  })
  assert.equal(saveConfig(file, { ...publicConfig(on), endpoint: 'http://localhost/other' }, on).apiKey, '')
})
