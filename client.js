// DSH provides React, themed controls, and the plugin detail slots.
window.__ModuleLoader__.load({
  id: 'dsh-openjiuwen-computer-use',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { IconCloseOutlineRegular, IconFullscreenOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives')
    const namespace = 'openjiuwen-computer-use'
    const packageName = 'dsh-' + namespace
    const base = 'api/' + namespace + '/'
    const previewPreferences = 'dsh.openjiuwen-computer-use.standard.preview.'
    const copy = {
  "en": {
    "preview": "Picture in picture",
    "previewImage": "Computer Use preview",
    "showPreview": "Show picture in picture",
    "hidePreview": "Hide picture in picture",
    "show": "Show",
    "snapshot": "Snapshot",
    "visible": "Visible",
    "waitingFrame": "Waiting for a frame",
    "movePreview": "Move picture in picture",
    "restorePreview": "Restore size",
    "zoomPreview": "Enlarge preview",
    "closePreview": "Close preview"
  },
  "zh": {
    "preview": "画中画",
    "previewImage": "电脑操作预览",
    "showPreview": "显示画中画",
    "hidePreview": "隐藏画中画",
    "show": "显示",
    "snapshot": "快照",
    "visible": "已显示",
    "waitingFrame": "等待画面",
    "movePreview": "移动画中画",
    "restorePreview": "还原大小",
    "zoomPreview": "放大画中画",
    "closePreview": "关闭画中画"
  }
}
    const previewStyles = `
      .ojcu-pip-layer { position: absolute; left: 0; right: 0; z-index: 8; overflow: clip; pointer-events: none; }
      .ojcu-pip { position: absolute; box-sizing: border-box; overflow: hidden; isolation: isolate; pointer-events: auto;
        padding: 0; border: 0; border-radius: 8px; color: var(--dsw-alias-label-secondary);
        background: var(--dsw-alias-bg-layer-1, Canvas); box-shadow: 0 7px 20px #15192324, 0 1px 4px #15192310;
        touch-action: none; user-select: none; }
      .ojcu-pip button, .ojcu-pip-visibility { -webkit-app-region: no-drag; border: 0; margin: 0; font: inherit; }
      .ojcu-pip-move { position: absolute; inset: 0; width: 100%; height: 100%; padding: 0; display: grid;
        place-items: center; background: transparent; color: inherit; cursor: grab; touch-action: none; }
      .ojcu-pip-move:active { cursor: grabbing; }
      .ojcu-pip-move img { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; object-fit: contain; pointer-events: none; }
      .ojcu-pip-move:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #628bea); outline-offset: -3px; }
      .ojcu-pip-actions { position: absolute; top: 8px; right: 8px; display: flex; gap: 5px; opacity: 0;
        pointer-events: none; transition: opacity 120ms ease-out; }
      .ojcu-pip:is(:hover,:has(:focus-visible),.ojcu-touch) .ojcu-pip-actions { opacity: 1; pointer-events: auto; }
      .ojcu-pip-actions button { display: grid; place-items: center; padding: 0; width: 29px; height: 29px;
        border-radius: 50%; color: white; background: #1d2026d9; backdrop-filter: blur(8px); cursor: pointer; }
      .ojcu-pip-actions button:hover { background: #121419f5; }
      .ojcu-pip-actions button:focus-visible { outline: 2px solid #92b7ff; outline-offset: 1px; }
      .ojcu-pip [data-corner] { position: absolute; width: 13px; height: 13px; touch-action: none; }
      .ojcu-pip [data-corner=nw] { top: 0; left: 0; cursor: nwse-resize; }
      .ojcu-pip [data-corner=ne] { top: 0; right: 0; cursor: nesw-resize; }
      .ojcu-pip [data-corner=sw] { bottom: 0; left: 0; cursor: nesw-resize; }
      .ojcu-pip [data-corner=se] { bottom: 0; right: 0; cursor: nwse-resize; }
      .ojcu-pip:is(:hover,:has(:focus-visible),.ojcu-touch) [data-corner=se]::after { content: ""; position: absolute;
        right: 4px; bottom: 4px; width: 7px; height: 7px; border: solid white; border-width: 0 2px 2px 0;
        border-radius: 0 0 3px; filter: drop-shadow(0 0 1.5px #292b30); }
      .ojcu-pip-visibility { display: inline-flex; align-items: center; gap: 6px; padding: 4px 7px;
        white-space: nowrap; font-size: 12px; border-radius: 6px; background: transparent;
        color: var(--dsw-alias-label-secondary, GrayText); cursor: pointer; }
      .ojcu-pip-visibility:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-active); }
      .ojcu-pip-visibility[data-in-chat] { position: absolute; z-index: 9; top: 3px; right: 12px;
        background: var(--dsw-alias-bg-layer-1, Canvas); }
      @container (max-width: 460px) { .ojcu-pip-visibility .ojcu-pip-state { display: none; } }
      @media (pointer: coarse) { .ojcu-pip-actions { top: 12px; right: 12px; }
        .ojcu-pip-actions button { width: 44px; height: 44px; }
        .ojcu-pip [data-corner=sw], .ojcu-pip [data-corner=se] { width: 22px; height: 22px; } }
      @media (prefers-reduced-motion: reduce) { .ojcu-pip-actions { transition: none; } }
    `

    // The composer owns the session and its single frame subscription. A main
    // conversation also supplies a header seat; embedded and blank views may omit it.
    const headers = new Map()
    const headerChanges = new EventTarget()
    function subscribeHeaders(update) {
      headerChanges.addEventListener('change', update)
      return () => headerChanges.removeEventListener('change', update)
    }
    function PreviewHeader({ sessionId }) {
      const ref = React.useRef(null)
      React.useLayoutEffect(() => {
        const node = ref.current
        headers.set(sessionId, node)
        headerChanges.dispatchEvent(new Event('change'))
        return () => {
          if (headers.get(sessionId) === node) headers.delete(sessionId)
          headerChanges.dispatchEvent(new Event('change'))
        }
      }, [sessionId])
      return h('span', { ref, style: { display: 'contents' } })
    }

    function readPreference(key) {
      try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
    }
    function usePreviewFrame(sessionId, closed) {
      const [view, setView] = React.useState(null)
      React.useEffect(() => {
        if (!sessionId) return
        let events
        function subscribe() {
          events?.close()
          events = undefined
          if (document.hidden) return
          const query = new URLSearchParams({ session: sessionId, frames: closed ? '0' : '1' })
          const source = events = new EventSource(base + 'preview?' + query)
          source.onmessage = ({ data }) => {
            if (source !== events) return
            const next = JSON.parse(data)
            if (!next.active) { setView(null); return }
            setView(previous => ({ title: next.title, snapshot: next.snapshot,
              image: 'image' in next ? next.image : previous?.image }))
          }
          source.onerror = () => { if (source === events) setView(null) }
        }
        subscribe()
        document.addEventListener('visibilitychange', subscribe)
        return () => { document.removeEventListener('visibilitychange', subscribe); events?.close(); events = undefined }
      }, [sessionId, closed])
      return view
    }

    function usePreviewArea(chat, anchor, header, showing) {
      const [area, setArea] = React.useState(null)
      React.useLayoutEffect(() => {
        if (!chat || !showing) return
        const card = anchor.closest('[data-composer-card]')
        const scroll = anchor.closest('[data-conversation-scroll]')
        function measure() {
          const body = chat.getBoundingClientRect(), input = card?.getBoundingClientRect()
          const top = header ? 0 : 34
          let start = top, end = body.height
          if (input?.height && input.bottom > body.top && input.top < body.bottom) {
            end = Math.max(start, input.top - body.top)
            const below = Math.max(top, input.bottom - body.top)
            // A home-screen composer can sit in the middle of the conversation.
            if (body.height - below > end - start) { start = below; end = body.height }
          }
          const next = { width: body.width, height: Math.max(0, end - start), top: start,
            screenLeft: body.left, screenTop: body.top + start }
          setArea(old => old && Object.keys(next).every(k => old[k] === next[k]) ? old : next)
        }
        const observer = new ResizeObserver(measure)
        for (const node of [chat, card, anchor.closest('[data-composer-seat]')]) if (node) observer.observe(node)
        scroll?.addEventListener('scroll', measure, { passive: true })
        measure()
        return () => { observer.disconnect(); scroll?.removeEventListener('scroll', measure) }
      }, [chat, anchor, header, showing])
      return area
    }

    const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
    function fitPreview(position, area, ratio, enlarged = false) {
      const pad = Math.min(12, area.width / 4, area.height / 4)
      const max = Math.max(1, Math.min(area.width - 2 * pad, (area.height - 2 * pad) * ratio))
      const desired = Number.isFinite(position?.width) ? position.width : Math.min(320, area.width * .4)
      const width = enlarged ? max : clamp(desired, Math.min(192, max), max)
      const height = width / ratio
      const left = Number.isFinite(position?.left) ? position.left : area.width - width - 16
      const top = Number.isFinite(position?.top) ? position.top : 16
      return { left: clamp(left, pad, area.width - width - pad), top: clamp(top, pad, area.height - height - pad), width, height }
    }
    function gestureBounds(start, dx, dy, area, ratio) {
      const { box, corner } = start
      if (!corner) return fitPreview({ ...box, left: box.left + dx, top: box.top + dy }, area, ratio)
      const west = corner.endsWith('w'), north = corner.startsWith('n')
      const dw = Math.abs(dx) >= Math.abs(dy * ratio) ? (west ? -dx : dx) : (north ? -dy : dy) * ratio
      const resized = fitPreview({ width: box.width + dw }, area, ratio)
      return fitPreview({ width: resized.width, left: box.left + (west ? box.width - resized.width : 0),
        top: box.top + (north ? box.height - resized.height : 0) }, area, ratio)
    }

    function ConversationPreview({ sessionId, t }) {
      const key = previewPreferences + 'chat.' + sessionId
      const [pref, setPref] = React.useState(() => readPreference(key) ?? {})
      const [legacy] = React.useState(() => readPreference(previewPreferences + 'bounds'))
      const [anchor, setAnchor] = React.useState(null)
      const chat = anchor?.closest('[data-conversation-content]')
      const seat = React.useSyncExternalStore(subscribeHeaders, () => headers.get(sessionId))
      const header = seat && chat?.parentElement?.contains(seat) ? seat : null
      const closed = pref.closed === true
      const view = usePreviewFrame(sessionId, closed)
      const showing = Boolean(view && !closed)
      const area = usePreviewArea(chat, anchor, header, showing)
      const trigger = React.useRef(null), gesture = React.useRef(null)
      const [ratio, setRatio] = React.useState(16 / 9)
      const [moving, setMoving] = React.useState(null)
      const [touch, setTouch] = React.useState(false)
      React.useEffect(() => {
        if (!showing) { gesture.current = null; setMoving(null); setTouch(false) }
      }, [showing])
      const marker = h('span', { ref: setAnchor, hidden: true })
      if (!chat || (!view && !closed)) return marker

      function save(next) {
        setPref(next)
        try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* In-memory preferences still work. */ }
      }
      function visibility(hide) {
        save({ ...pref, closed: hide })
        if (hide) trigger.current?.focus({ preventScroll: true })
      }
      const title = view?.image?.name || view?.title || t('previewImage')
      const label = t(closed ? 'showPreview' : 'hidePreview')
      const visibilityButton = h('button', { ref: trigger, type: 'button', className: 'ojcu-pip-visibility',
        'data-in-chat': header ? undefined : '', 'aria-label': label, 'aria-expanded': showing,
        title: label + (showing ? ' · ' + title : ''), onClick: e => { e.stopPropagation(); visibility(!closed) } },
      h('svg', { width: 15, height: 15, viewBox: '0 0 18 18', fill: 'none', stroke: 'currentColor', 'aria-hidden': true },
        h('rect', { x: 1.5, y: 3, width: 15, height: 12, rx: 2 }), h('rect', { x: 9, y: 8.5, width: 5.5, height: 4.5, rx: .7, fill: 'currentColor', stroke: 'none' })),
      t('preview'), h('span', { className: 'ojcu-pip-state' }, t(closed ? 'show' : view?.snapshot ? 'snapshot' : 'visible')))
      let pane
      if (showing && area?.width > 0 && area.height > 0) {
        // Version 0.3.0 stored viewport coordinates. Keep a user's previous
        // placement within the new conversation bounds and derive height from the frame.
        const normal = pref.normal ?? (legacy && { left: legacy.left - area.screenLeft, top: legacy.top - area.screenTop, width: legacy.width })
        const bounds = moving ?? fitPreview(pref.zoom ?? normal, area, ratio, !!pref.zoom)
        function zoom() {
          if (pref.zoom) { save({ ...pref, zoom: null }); return }
          const large = fitPreview(null, area, ratio, true)
          const right = bounds.left + bounds.width / 2 >= area.width / 2
          save({ ...pref, zoom: { left: right ? bounds.left + bounds.width - large.width : bounds.left, top: bounds.top } })
        }
        function down(e) {
          if (gesture.current || e.button !== 0 || !e.isPrimary) return
          const handle = e.target.closest('[data-move],[data-corner]')
          if (!handle) return
          e.stopPropagation()
          handle.setPointerCapture(e.pointerId)
          gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, box: bounds, corner: handle.dataset.corner }
        }
        function update(e, finish) {
          const start = gesture.current
          if (!start || e.pointerId !== start.id) return
          const dx = e.clientX - start.x, dy = e.clientY - start.y
          if (Math.hypot(dx, dy) >= 4) start.moved = true
          if (start.moved) {
            const box = gestureBounds(start, dx, dy, area, ratio)
            if (!finish) setMoving(box)
            else save(pref.zoom && !start.corner ? { ...pref, zoom: box } : { ...pref, normal: box, zoom: null })
          } else if (finish && e.pointerType === 'touch' && !start.corner) setTouch(value => !value)
          if (finish) { gesture.current = null; setMoving(null) }
        }
        function cancel(e) {
          if (gesture.current?.id === e.pointerId) { gesture.current = null; setMoving(null) }
        }
        function keyDown(e) {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); visibility(true); return }
          if (!e.target.hasAttribute('data-move')) return
          const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
          if (!delta) return
          e.preventDefault(); e.stopPropagation()
          const step = e.shiftKey ? 32 : 8
          const box = gestureBounds({ box: bounds }, delta[0] * step, delta[1] * step, area, ratio)
          save(pref.zoom ? { ...pref, zoom: box } : { ...pref, normal: box })
        }
        const action = (className, name, fn, icon) => h('button', { type: 'button', className,
          title: t(name), 'aria-label': t(name), onClick: fn }, icon)
        const restoreIcon = h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M14 2l-4 4m0-4v4h4M2 14l4-4m0 4v-4H2' }))
        pane = h('div', { className: 'ojcu-pip-layer', style: { top: area.top, height: area.height } },
          h('section', { className: 'ojcu-pip' + (touch ? ' ojcu-touch' : ''), style: bounds, 'aria-label': title,
            onPointerDown: down, onPointerMove: e => update(e, false), onPointerUp: e => update(e, true),
            onPointerCancel: cancel, onLostPointerCapture: cancel, onKeyDown: keyDown,
            onMouseDown: e => e.stopPropagation(), onClick: e => e.stopPropagation() },
          h('button', { type: 'button', className: 'ojcu-pip-move', 'data-move': '', 'aria-label': t('movePreview'),
            onDoubleClick: zoom, onClick: e => { if (e.detail === 0) zoom() } },
          view.image ? h('img', { alt: title, draggable: false, src: 'data:' + view.image.mimeType + ';base64,' + view.image.data,
            onLoad: e => { const { naturalWidth, naturalHeight } = e.currentTarget; if (naturalWidth && naturalHeight) setRatio(naturalWidth / naturalHeight) } })
            : h('span', { role: 'status' }, t('waitingFrame'))),
          h('div', { className: 'ojcu-pip-actions' },
            action('ojcu-pip-zoom', pref.zoom ? 'restorePreview' : 'zoomPreview', zoom, pref.zoom ? restoreIcon : h(IconFullscreenOutlineRegular, { size: 15 })),
            action('ojcu-pip-close', 'closePreview', () => visibility(true), h(IconCloseOutlineRegular, { size: 15 }))),
          ['nw', 'ne', 'sw', 'se'].map(corner => h('span', { key: corner, 'data-corner': corner, 'aria-hidden': true }))))
      }
      return h(React.Fragment, null, marker, h('style', null, previewStyles),
        createPortal(visibilityButton, header || chat), pane && createPortal(pane, chat))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(namespace, copy))
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities', id: packageName, order: -6,
        }, PreviewHeader))
        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
          name: 'conversation.input.overlay', id: packageName, locale: namespace,
        }, ({ sessionId, t }) => h(ConversationPreview, { key: sessionId, sessionId, t })))
      },
    }
  },
})
