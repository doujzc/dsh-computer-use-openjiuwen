import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import React, { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function setup(t) {
  const dom = new JSDOM(`<main data-phase="active"><div data-slot="conversation.header">
    <header><div id="header" data-slot="conversation.session.header.utilities"></div></header></div>
    <div data-conversation-content><div data-conversation-scroll><div data-composer-seat><div data-composer-card>
      <div data-composer-overlay></div></div></div></div></div></main>`,
  { url: 'http://localhost/', runScripts: 'outside-only', pretendToBeVisual: true })
  const { window } = dom, doc = window.document
  const globals = new Map()
  for (const [key, value] of Object.entries({ window, document: doc, IS_REACT_ACT_ENVIRONMENT: true })) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key))
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  }
  const streams = []
  window.EventSource = class {
    constructor(url) { this.params = new URL(url, doc.baseURI).searchParams; streams.push(this) }
    close() { this.closed = true }
  }
  window.ResizeObserver = class { observe() {} disconnect() {} }
  window.HTMLElement.prototype.setPointerCapture = () => {}
  const content = doc.querySelector('[data-conversation-content]'), card = doc.querySelector('[data-composer-card]')
  const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height })
  content.getBoundingClientRect = () => rect(160, 50, 800, 520)
  card.getBoundingClientRect = () => rect(225, 455, 670, 100)
  doc.querySelector('[data-composer-seat]').getBoundingClientRect = card.getBoundingClientRect
  const slots = new Map(), strings = {}
  const primitive = new Proxy({}, { get: () => () => h('svg') })
  window.__ModuleLoader__ = { load({ factory }) {
    const client = factory(name => ({ react: React, 'react-dom': { createPortal } })[name] ?? primitive)
    client.apply({ effect: fn => fn(), locale: { register(_, values) { Object.assign(strings, values.en) } },
      slots: { inject: (_, fn) => fn(), register(meta, component) { slots.set(meta.name, component) } } })
  } }
  window.eval(source)
  const overlayRoot = createRoot(doc.querySelector('[data-composer-overlay]')), headerRoot = createRoot(doc.querySelector('#header'))
  t.after(() => {
    act(() => { overlayRoot.unmount(); headerRoot.unmount() })
    dom.window.close()
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else delete globalThis[key]
    }
  })
  function mount(key, header = true) {
    const props = { key, sessionId: key, t: id => strings[id] }
    const Header = slots.get('conversation.session.header.utilities')
    act(() => {
      headerRoot.render(header && Header ? h(Header, props) : null)
      overlayRoot.render(h(slots.get('conversation.input.overlay'), props))
    })
  }
  const current = () => streams.findLast(s => !s.closed)
  const send = data => act(() => current().onmessage({ data: JSON.stringify(data) }))
  const frame = (w, hgt) => {
    send({ active: true, title: 'Fixture', image: { mimeType: 'image/png', data: 'dGVzdA==', name: 'Fixture' } })
    const image = doc.querySelector('.ojcu-pip img')
    Object.defineProperties(image, { naturalWidth: { configurable: true, value: w }, naturalHeight: { configurable: true, value: hgt } })
    act(() => image.dispatchEvent(new window.Event('load')))
  }
  const pane = () => doc.querySelector('.ojcu-pip')
  const click = node => { assert.ok(node); act(() => node.click()) }
  const box = () => Object.fromEntries(['left', 'top', 'width', 'height'].map(k => [k, parseFloat(pane().style[k])]))
  function drag(element, dx, dy) {
    for (const [type, x, y] of [['pointerdown', 30, 30], ['pointermove', 30 + dx, 30 + dy], ['pointerup', 30 + dx, 30 + dy]]) {
      const event = new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 })
      Object.assign(event, { pointerId: 1, isPrimary: true, pointerType: 'mouse' })
      act(() => element.dispatchEvent(event))
    }
  }
  return { mount, send, frame, doc, content, pane, current, click, box, drag, window }
}

test('the conversation owns a borderless draggable frame that fits the original image and restores its geometry', t => {
  const ui = setup(t)
  ui.mount('A')
  ui.frame(800, 400)
  assert.ok(ui.content.contains(ui.pane()))
  assert.ok(ui.doc.querySelector('header .ojcu-pip-visibility'))
  assert.equal(ui.pane().querySelector('.ojcu-pip-head'), null)
  const initial = ui.box()
  assert.equal(initial.width, initial.height * 2)
  ui.drag(ui.pane().querySelector('.ojcu-pip-move'), -100, 25)
  assert.deepEqual(ui.box(), { ...initial, left: initial.left - 100, top: initial.top + 25 })
  const before = ui.box()
  ui.drag(ui.pane().querySelector('[data-corner="sw"]'), -60, 30)
  const resized = ui.box()
  assert.equal(resized.width, before.width + 60)
  assert.equal(resized.left + resized.width, before.left + before.width)
  assert.equal(resized.width, resized.height * 2)
  ui.click(ui.pane().querySelector('.ojcu-pip-zoom'))
  assert.ok(ui.box().width > resized.width)
  ui.drag(ui.pane().querySelector('.ojcu-pip-move'), -20, 10)
  ui.click(ui.pane().querySelector('.ojcu-pip-zoom'))
  assert.deepEqual(ui.box(), resized)
  ui.frame(300, 600)
  assert.equal(ui.box().height, ui.box().width * 2)
  assert.ok(ui.box().height + ui.box().top <= 405)
})

test('all four corners resize proportionally and leave the opposite corner in place', t => {
  const ui = setup(t)
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    ui.mount(corner)
    ui.frame(800, 400)
    ui.drag(ui.pane().querySelector('.ojcu-pip-move'), -120, 74)
    const before = ui.box()
    const west = corner.endsWith('w'), north = corner.startsWith('n')
    ui.drag(ui.pane().querySelector('[data-corner="' + corner + '"]'), west ? -48 : 48, north ? -24 : 24)
    assert.deepEqual(ui.box(), {
      left: before.left - (west ? 48 : 0), top: before.top - (north ? 24 : 0),
      width: before.width + 48, height: before.height + 24,
    })
  }
})

test('closing releases the stream and survives a turn end, reset and remount only in that conversation', t => {
  const ui = setup(t)
  ui.mount('A', false)
  ui.frame(640, 360)
  const initial = ui.box()
  ui.click(ui.pane().querySelector('.ojcu-pip-close'))
  assert.equal(ui.pane(), null)
  assert.equal(ui.current().params.get('frames'), '0')
  for (const message of [{ active: false }, { active: true, title: 'Next call' }, { active: false }]) {
    ui.send(message)
    assert.equal(ui.pane(), null)
  }
  ui.mount('B')
  assert.equal(ui.current().params.get('frames'), '1')
  ui.frame(640, 360)
  assert.ok(ui.pane())
  ui.mount('A', false)
  assert.equal(ui.current().params.get('frames'), '0')
  ui.send({ active: true, title: 'Later turn' })
  assert.equal(ui.pane(), null)
  ui.click(ui.content.querySelector('.ojcu-pip-visibility'))
  assert.equal(ui.current().params.get('frames'), '1')
  ui.frame(640, 360)
  assert.deepEqual(ui.box(), initial)
  ui.send({ active: false })
  assert.equal(ui.pane(), null)
})
