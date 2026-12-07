import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import React, { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { Simulate } from 'react-dom/test-utils'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const git = { source: 'git', repository: 'https://example.org/owner/sdk.git', branch: 'develop' }
const builtin = { mode: 'builtin', repository: git.repository, branch: git.branch, commit: 'abcd'.repeat(10),
  directory: 'release-a', driver: '/sdk/driver' }

async function settings(t, { status = {}, routes = {}, sessionId, lastMainSession } = {}) {
  const dom = new JSDOM('<div id="settings"></div>', { url: 'http://localhost', runScripts: 'outside-only' })
  const { window } = dom, doc = window.document
  const globals = new Map()
  for (const [key, value] of Object.entries({ window, document: doc, IS_REACT_ACT_ENVIRONMENT: true })) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  let state = { settings: git, platform: 'darwin', job: { busy: false, phase: 'idle' }, active: builtin,
    compile: { supported: false }, decisions: { supported: false }, ...status }
  const calls = []
  window.fetch = async (url, options) => {
    const route = url.split('/').pop()
    const body = options.body && JSON.parse(options.body)
    calls.push({ route, body })
    if (route === 'status' && !routes.status) return Response.json(state)
    assert.ok(routes[route], 'Unexpected route: ' + route)
    return Response.json(await routes[route](body, patch => (state = { ...state, ...patch })))
  }
  const strings = {}, slots = new Map()
  const primitive = new Proxy({
    Button: ({ icon, variant, size, children, ...props }) => h('button', props, children),
    Input: ({ icon, ...props }) => h('input', props),
  }, { get(target, name) { return target[name] ?? (() => null) } })
  window.__ModuleLoader__ = { load({ factory }) {
    const client = factory(name => ({ react: React, 'react-dom': { createPortal } })[name] ?? primitive)
    client.apply({ effect: fn => fn(), locale: { register(_, values) { Object.assign(strings, values.en) } },
      slots: { inject: (_, fn) => fn(), register(meta, component) { slots.set(meta.name, component) } } })
  } }
  window.eval(source)
  const root = createRoot(doc.getElementById('settings'))
  t.after(() => {
    act(() => root.unmount())
    dom.window.close()
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  const translate = (key, vars = {}) => strings[key]?.replace(/\{(\w+)\}/g, (_, name) => vars[name]) ?? key
  if (lastMainSession) await act(async () => root.render(h(slots.get('conversation.session.header.utilities'), { sessionId: lastMainSession })))
  await act(async () => root.render(h(slots.get('plugins.bundle.config'), { t: translate, sessionId })))
  const label = (selector, value) => Array.from(doc.querySelectorAll(selector)).find(node => node.textContent.trim() === value)
  const click = async node => { assert.ok(node, 'Control should exist'); await act(async () => node.click()) }
  const button = value => label('button', value)
  const disclosure = async name => {
    const summary = label('summary', name)
    assert.ok(summary, name)
    await act(async () => {
      summary.parentElement.open = !summary.parentElement.open
      await new Promise(resolve => window.setTimeout(resolve, 0))
    })
  }
  const change = async (name, value) => {
    const field = doc.querySelector('[name="' + name + '"]')
    assert.ok(field, name)
    await act(async () => { field.value = value; Simulate.change(field) })
  }
  return { doc, calls, button, click, change, disclosure, label, translate }
}

test('Debug stays collapsed and only reads status when opened, including on a Compile-capable SDK', async t => {
  const ui = await settings(t, { status: { compile: { supported: true, enabled: false, hidden: [] } } })
  assert.equal(ui.doc.querySelector('details')?.open, false)
  assert.deepEqual(ui.calls, [])
  await ui.disclosure('Debug')
  assert.deepEqual(ui.calls.map(c => c.route), ['status'])
  assert.ok(ui.label('summary', 'Compiled packages'))
  assert.equal(ui.button('Save model settings'), undefined)
  assert.ok(ui.doc.querySelector('dd')?.textContent)
})

test('Debug opens the standalone monitor directly for the current conversation even before an SDK is installed', async t => {
  const ui = await settings(t, { sessionId: 'chat-a', status: { active: null }, routes: { monitor: () => ({ ok: true }) } })
  await ui.disclosure('Debug')
  await ui.click(ui.button('Open operation monitor'))
  assert.deepEqual(ui.calls.map(entry => entry.route), ['status', 'monitor'])
  assert.deepEqual(ui.calls[1].body, { session: 'chat-a', language: 'en' })
})

test('global plugin settings open the monitor on the conversation the user just viewed', async t => {
  const ui = await settings(t, { lastMainSession: 'new-chat', routes: { monitor: () => ({ ok: true }) } })
  await ui.disclosure('Debug')
  await ui.click(ui.button('Open operation monitor'))
  assert.equal(ui.calls.at(-1).body.session, 'new-chat')
})

test('switching from a saved local source to Git fills and checks the public GitHub develop branch', async t => {
  const ui = await settings(t, { status: { settings: { source: 'local', path: '/work/sdk' } },
    routes: { check: () => ({ comparison: 'available' }) } })
  await ui.disclosure('Debug')
  await ui.change('source', 'git')
  assert.equal(ui.doc.querySelector('[name=repository]').value, 'https://github.com/openjiuwen-ai/computer-use.git')
  assert.equal(ui.doc.querySelector('[name=branch]').value, 'develop')
  await ui.click(ui.button('Check for updates'))
  assert.deepEqual(ui.calls.at(-1).body, { source: 'git', repository: 'https://github.com/openjiuwen-ai/computer-use.git', branch: 'develop' })
})

test('checking a local working tree, installing it, and restoring the pinned SDK use separate explicit actions', async t => {
  const local = { source: 'local', path: '/work/my copy' }
  const active = { ...builtin, mode: 'local', repository: local.path, commit: null, branch: null,
    directory: 'release-b', dirty: true, fingerprint: 'c'.repeat(64) }
  const ui = await settings(t, { routes: {
    check: () => ({ ...local, commit: null, fingerprint: active.fingerprint, comparison: 'differentSource' }),
    sync: (_, set) => set({ active, settings: local, job: { busy: false, phase: 'updated' } }),
    restore: (_, set) => set({ active: builtin, job: { busy: false, phase: 'updated' } }),
  } })
  await ui.disclosure('Debug')
  await ui.change('source', 'local')
  await ui.change('path', local.path)
  await ui.click(ui.button('Check for updates'))
  assert.deepEqual(ui.calls.filter(c => c.route === 'check').map(c => c.body), [local])
  assert.ok(ui.doc.body.textContent.includes(builtin.commit))
  await ui.click(ui.button('Sync and update'))
  assert.deepEqual(ui.calls.filter(c => c.route === 'sync').map(c => c.body), [local])
  assert.ok(ui.doc.body.textContent.includes(active.fingerprint))
  assert.ok(ui.doc.body.textContent.includes(active.driver))
  await ui.click(ui.button('Restore bundled SDK'))
  assert.deepEqual(ui.calls.filter(c => c.route === 'restore').map(c => c.body), [{}])
  assert.ok(ui.doc.body.textContent.includes(builtin.commit))
  assert.ok(!ui.doc.body.textContent.includes(active.fingerprint))
})

test('the Git form accepts a manually entered repository and branch without development shortcuts', async t => {
  const ui = await settings(t, { routes: { check: () => ({ comparison: 'available' }) } })
  await ui.disclosure('Debug')
  assert.ok(!ui.label('span', 'Development branches'), 'unexpected development branches label')
  assert.ok(!ui.button('Decisions'), 'unexpected Decisions branch shortcut')
  assert.ok(!ui.button('Compile'), 'unexpected Compile branch shortcut')
  const repo = 'https://example.org/team/sdk.git'
  await ui.change('repository', repo)
  await ui.change('branch', 'feature/custom')
  await ui.click(ui.button('Check for updates'))
  assert.deepEqual(ui.calls.at(-1), { route: 'check', body: { source: 'git', repository: repo, branch: 'feature/custom' } })
})

test('advanced features follow active runtime capabilities', async t => {
  const initial = { supported: true, enabled: false, provider: 'chat', endpoint: 'https://example.org/m', model: 'm', hasKey: true }
  const prefs = { supported: true, enabled: true, hidden: [], packages: [] }
  const ui = await settings(t, { status: { decisions: initial, compile: prefs }, routes: {
    decisions: body => ({ ...initial, ...body, hasKey: true }),
    compile: body => body.action === 'list' ? [{ program_id: 'mail.open', version: '12345678', when_to_use: 'Open mail' }] : prefs,
  } })
  await ui.disclosure('Debug')
  await ui.click(ui.button('Save model settings'))
  assert.deepEqual(ui.calls.at(-1).body, { enabled: false, provider: 'chat', endpoint: initial.endpoint, model: 'm' })
  await ui.disclosure('Compiled packages')
  assert.equal(ui.calls.at(-1).body.action, 'list')
  await ui.click(ui.label('label', 'mail.open').querySelector('input'))
  assert.deepEqual(ui.calls.at(-1).body, { action: 'method', id: 'mail.open', enabled: false })
})

test('permissions and real diagnostics are opt-in; resetting is global and retains source settings', async t => {
  const ui = await settings(t, { sessionId: 'chat-A', routes: {
    permissions: () => ({ accessibility: true, input: true, screenCapture: false }),
    diagnostics: () => ({ checks: [
      { id: 'mcp', ok: true, detail: 'tools/list OK', durationMs: 43 },
      { id: 'screenshot', ok: false, detail: 'Permission denied', durationMs: 17 },
      { id: 'preview', ok: false, detail: 'No first frame', durationMs: 18 },
    ] }),
    reset: () => ({ reset: true }),
  } })
  await ui.disclosure('Debug')
  await ui.click(ui.button('Check DSH permissions'))
  assert.ok(ui.doc.body.textContent.includes('Screen Recording'))
  await ui.click(ui.button('Run diagnostics'))
  assert.deepEqual(ui.calls.at(-1), { route: 'diagnostics', body: { session: 'chat-A' } })
  assert.ok(ui.doc.body.textContent.includes('No first frame'))
  assert.ok(ui.doc.body.textContent.includes('17 ms'))
  await ui.click(ui.button('Reset SDK'))
  assert.deepEqual(ui.calls.filter(c => c.route === 'reset').map(c => c.body), [{}])
  assert.equal(ui.doc.querySelector('[name=repository]').value, git.repository)
})

test('the first-use state needs no manual install; bundled downloads show their actual stages', async t => {
  const ui = await settings(t, { status: { active: null, job: { mode: 'builtin', busy: true, phase: 'fetch' } } })
  await ui.disclosure('Debug')
  const bar = ui.doc.querySelector('[role=progressbar]')
  assert.equal(bar.getAttribute('aria-label'), 'Downloading the SDK')
  assert.equal(ui.doc.querySelectorAll('.ojcu-step').length, 3)
  assert.ok(ui.doc.body.textContent.includes('prepared on first use'))
  assert.deepEqual(ui.calls.map(c => c.route), ['status'])
})

test('Windows permissions use the desktop session result and diagnostics accept a plugin settings page without a conversation', async t => {
  const ui = await settings(t, { status: { platform: 'win32' }, routes: {
    permissions: () => ({ platform: 'windows', ready: false }),
    diagnostics: () => ({ checks: [{ id: 'preview', ok: true, detail: '640 × 480', durationMs: 25 }] }),
  } })
  await ui.disclosure('Debug')
  await ui.click(ui.button('Check desktop session'))
  assert.ok(ui.doc.querySelector('[role=alert]').textContent.includes('unlocked Windows desktop'))
  await ui.click(ui.button('Run diagnostics'))
  assert.deepEqual(ui.calls.at(-1), { route: 'diagnostics', body: {} })
})

test('global recovery remains available when a runtime probe hangs or reading status fails', async t => {
  let finish, statusReads = 0
  const ui = await settings(t, { routes: {
    status: (_body, set) => {
      if (++statusReads === 1) throw new Error('Cannot read runtime status')
      return set({})
    },
    diagnostics: () => new Promise(resolve => { finish = resolve }),
    reset: () => ({ reset: true }),
  } })
  await ui.disclosure('Debug')
  assert.ok(ui.doc.body.textContent.includes('Cannot read runtime status'))
  await ui.click(ui.button('Reset SDK'))
  await ui.click(ui.button('Run diagnostics'))
  assert.equal(ui.button('Running diagnostics…').disabled, true)
  await ui.click(ui.button('Reset SDK'))
  await act(async () => finish({ checks: [{ id: 'mcp', ok: false, detail: 'stale probe', durationMs: 3 }] }))
  assert.equal(ui.calls.filter(c => c.route === 'reset').length, 2)
  assert.ok(!ui.doc.body.textContent.includes('stale probe'))
  assert.equal(ui.button('Run diagnostics').disabled, false)
})

test('a permission check that prepares the first SDK refreshes the active source and keeps the permission result', async t => {
  const ui = await settings(t, { status: { active: null }, routes: {
    permissions: (_body, update) => {
      update({ active: builtin })
      return { accessibility: true, screenCapture: true }
    },
  } })
  await ui.disclosure('Debug')
  await ui.click(ui.button('Check DSH permissions'))
  assert.ok(ui.doc.body.textContent.includes(builtin.driver))
  assert.ok(ui.doc.body.textContent.includes('has desktop permissions'))
  assert.equal(ui.calls.filter(c => c.route === 'sync').length, 0)
})
