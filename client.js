// DSH provides React, themed controls, and the plugin detail slots.
window.__ModuleLoader__.load({
  id: 'dsh-openjiuwen-computer-use',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { Button, Input, IconBranchOutlineRegular, IconRefreshOutlineRegular,
      IconShieldOutlineRegular, IconCheckCircleOutlineRegular, IconCloseOutlineRegular,
      IconFullscreenOutlineRegular } = require('@deepseek-ai/dsh-client-ui-primitives')
    const packageName = 'dsh-openjiuwen-computer-use'
    const panelId = 'openjiuwen-computer-use-debug'
    const base = 'api/openjiuwen-computer-use/'
    const publicSource = { repository: 'https://github.com/openjiuwen-ai/computer-use.git', branch: 'develop' }
    const buildSteps = ['fetch', 'install', 'build', 'verify']
    const copy = {
      en: {
        monitor: 'Open operation monitor',
        monitorLanguage: 'en',
        compileOn: 'Enable Compile', packages: 'Compiled packages', refreshPackages: 'Refresh', noPackages: 'No published methods',
        sourceTitle: 'Install from source', sourceScope: 'The installed SDK is used in every conversation.',
        sourceType: 'Source', git: 'Git repository', local: 'Local working tree', path: 'Working tree path', localHint: 'Includes current uncommitted changes.',
        checkBusy: 'Checking source…',
        installSource: 'Sync and update', restore: 'Restore bundled SDK', restoring: 'Restoring…',
        runtime: 'Active SDK', firstUse: 'The bundled SDK is prepared on first use.', builtin: 'Bundled SDK',
        commit: 'Commit', fingerprint: 'Source fingerprint', dirty: 'Includes uncommitted changes',
        driver: 'Native driver', runtimePath: 'Install directory', sdkVersion: 'Version', mode: 'Installation', location: 'Source',
        checks: 'Diagnostics', runChecks: 'Run diagnostics', runningChecks: 'Running diagnostics…',
        diagnostic_mcp: 'MCP connection', diagnostic_accessibility: 'Read accessibility tree',
        diagnostic_screenshot: 'Screenshot', diagnostic_preview: 'First preview frame',
        passed: 'Passed', failedCheck: 'Failed', reset: 'Reset SDK', resetting: 'Resetting…',
        resetHint: 'End SDK sessions in all conversations and keep your settings.', resetDone: 'SDK sessions reset.',
        decisionsOn: 'Enable Decisions', protocol: 'API protocol', modelName: 'Model', endpoint: 'Full request URL',
        saveDecisions: 'Save model settings', savedDecisions: 'Saved', savedKey: 'Saved key', removeKey: 'Remove saved key',
        repository: 'Repository URL', branch: 'Branch',
        syncing: 'Installing…', retrySync: 'Retry installation', loading: 'Loading settings…',
        check: 'Checking for updates', verifyCurrent: 'Verifying the installed SDK',
        fetchBuiltin: 'Downloading the SDK', fetchLocal: 'Copying the working tree',
        fetch: 'Fetching source', install: 'Installing dependencies', build: 'Building the {platform} driver', verify: 'Verifying MCP tools',
        checkLabel: 'Check for updates', verifyCurrentLabel: 'Verify installation',
        checkNow: 'Check for updates',
        tipCurrent: 'Up to date', tipAvailable: 'Update available',
        tipEmpty: 'Ready to install', tipSource: 'Different from the active source',
        preview: 'Picture in picture', waitingFrame: 'Waiting for a frame…', previewImage: 'Computer Use preview',
        snapshot: 'Last screenshot', show: 'Show', visible: 'Visible', showPreview: 'Show preview', hidePreview: 'Hide preview',
        movePreview: 'Move preview', zoomPreview: 'Enlarge preview', restorePreview: 'Restore size', closePreview: 'Close preview',
        fetchLabel: 'Source', fetchBuiltinLabel: 'Download', fetchLocalLabel: 'Copy source', installLabel: 'Dependencies', buildLabel: 'Driver', verifyLabel: 'MCP tools',
        step: 'Step {step} of {total}', tasks: '{done} / {total} build tasks',
        current: 'Already up to date', updated: 'Installation complete', failed: 'Installation failed',
        permissions: 'Check DSH permissions', checking: 'Checking permissions…', granted: 'DeepSeek Harness has desktop permissions.',
        desktop: 'Check desktop session', checkingDesktop: 'Checking desktop…', ready: 'The Windows desktop is ready.',
        unlock: 'Run DSH in the signed-in, unlocked Windows desktop.',
        grant: 'In System Settings → Privacy & Security, give DeepSeek Harness access to',
        accessibility: 'Accessibility', screenCapture: 'Screen Recording', log: 'Build log', retry: 'Retry',
      },
      zh: {
        monitor: '打开操作监控台',
        monitorLanguage: 'zh',
        compileOn: '启用 Compile', packages: '已编译的包', refreshPackages: '刷新', noPackages: '暂无已发布方法',
        sourceTitle: '从源码安装', sourceScope: '安装后，所有对话都会使用这个 SDK。',
        sourceType: '源码来源', git: 'Git 仓库', local: '本地工作树', path: '工作树路径', localHint: '使用当前工作树，包含未提交修改。',
        checkBusy: '正在检查源码…',
        installSource: '同步并更新', restore: '还原内置版本', restoring: '正在还原…',
        runtime: '当前生效的 SDK', firstUse: '首次调用时自动准备内置 SDK。', builtin: '内置 SDK',
        commit: '提交', fingerprint: '源码指纹', dirty: '包含未提交修改',
        driver: '原生驱动', runtimePath: '安装目录', sdkVersion: '版本', mode: '安装方式', location: '来源',
        checks: '诊断', runChecks: '运行自检', runningChecks: '正在自检…',
        diagnostic_mcp: 'MCP 连接', diagnostic_accessibility: '读取无障碍树',
        diagnostic_screenshot: '截图', diagnostic_preview: '预览首帧',
        passed: '通过', failedCheck: '失败', reset: '重置 SDK', resetting: '正在重置…',
        resetHint: '结束所有对话的 SDK 会话，保留配置。', resetDone: 'SDK 会话已重置。',
        decisionsOn: '启用 Decisions', protocol: '接口协议', modelName: '模型名称', endpoint: '完整请求地址',
        saveDecisions: '保存模型设置', savedDecisions: '已保存', savedKey: '已保存密钥', removeKey: '清除已保存密钥',
        repository: '仓库地址', branch: '分支',
        syncing: '正在安装…', retrySync: '重试安装', loading: '正在加载设置…',
        check: '正在检查更新', verifyCurrent: '正在校验已安装的 SDK',
        fetchBuiltin: '正在下载 SDK', fetchLocal: '正在复制工作树',
        fetch: '正在拉取源码', install: '正在安装依赖', build: '正在编译 {platform} 驱动', verify: '正在验证 MCP 工具',
        checkLabel: '检查更新', verifyCurrentLabel: '校验已有安装',
        checkNow: '检查更新',
        tipCurrent: '已是最新版本', tipAvailable: '有可用更新',
        tipEmpty: '可安装所选源码', tipSource: '与当前生效的源码不同',
        preview: '画中画', waitingFrame: '等待操作画面…', previewImage: '电脑操作预览',
        snapshot: '最近截图', show: '显示', visible: '已显示', showPreview: '显示画中画', hidePreview: '隐藏画中画',
        movePreview: '移动画中画', zoomPreview: '放大画中画', restorePreview: '还原大小', closePreview: '关闭画中画',
        fetchLabel: '获取源码', fetchBuiltinLabel: '下载 SDK', fetchLocalLabel: '复制源码', installLabel: '安装依赖', buildLabel: '编译驱动', verifyLabel: '验证工具',
        step: '第 {step} 步，共 {total} 步', tasks: '编译任务 {done} / {total}',
        current: '已是最新版本', updated: '安装完成', failed: '安装失败',
        permissions: '检查 DSH 权限', checking: '正在检查权限…', granted: 'DeepSeek Harness 的桌面权限已开启。',
        desktop: '检查桌面会话', checkingDesktop: '正在检查桌面…', ready: 'Windows 交互桌面已就绪。',
        unlock: '请在已登录并解锁的 Windows 桌面中运行 DSH。',
        grant: '请在「系统设置 → 隐私与安全性」中为 DeepSeek Harness 开启',
        accessibility: '辅助功能', screenCapture: '屏幕录制', log: '构建日志', retry: '重试',
      },
    }

    const styles = `
      .ojcu { container-type: inline-size; min-width: 0; padding: 0 16px; font-size: 13px;
        color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1);
        border: 1px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-lg); }
      .ojcu summary { cursor: pointer; font-weight: 550; }
      .ojcu > summary { padding: 13px 0; }
      .ojcu summary:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
      .ojcu-body, .ojcu-controls, .ojcu-section, .ojcu-package-list, .ojcu-package { display: grid; min-width: 0; gap: 12px; }
      .ojcu-section { padding: 16px 0; border-top: 1px solid var(--dsw-alias-border-l4); }
      .ojcu-body { padding-bottom: 4px; gap: 0; }
      .ojcu-controls { padding: 0; margin: 0; border: 0; }
      .ojcu-actions, .ojcu-reset, .ojcu-statushead { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
      .ojcu-statushead { justify-content: space-between; }
      .ojcu h4, .ojcu h5 { margin: 0; font: inherit; font-weight: 600; }
      .ojcu h4 { font-size: 15px; }
      .ojcu-meta, .ojcu-result { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 6px; }
      .ojcu-meta, .ojcu-count, .ojcu-log, .ojcu-check-detail { color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .ojcu code, .ojcu-count { font-family: var(--ds-font-family-code); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
      .ojcu-fields { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 1fr); gap: 12px; }
      .ojcu label { min-width: 0; display: grid; gap: 6px; font-weight: 500; }
      .ojcu label.ojcu-toggle { display: flex; align-items: center; width: fit-content; gap: 8px; }
      .ojcu-toggle input { margin: 0; }
      .ojcu input, .ojcu select { min-width: 0; }
      .ojcu select { justify-self: start; max-width: 100%; padding: 6px 9px; border-radius: var(--dsw-radius-md);
        border: 1px solid var(--dsw-alias-border-l4); background: var(--dsw-alias-bg-layer-1); color: inherit; font: inherit; }
      .ojcu-fields input { font-family: var(--ds-font-family-code); font-size: 13px; }
      .ojcu-runtime { display: grid; gap: 8px; padding: 12px; overflow-wrap: anywhere;
        border-radius: var(--dsw-radius-md); background: var(--dsw-alias-interactive-bg-active); }
      .ojcu-runtime dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; margin: 0; }
      .ojcu-runtime dt { color: var(--dsw-alias-label-secondary); }
      .ojcu-runtime dd { margin: 0; font: 12px/1.5 var(--ds-font-family-code, monospace); }
      .ojcu-checks { display: grid; gap: 10px; list-style: none; padding: 0; margin: 0; }
      .ojcu-checks li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 3px 10px; align-items: baseline; }
      .ojcu-check-detail { grid-column: 1/-1; overflow-wrap: anywhere; }
      .ojcu-checks [data-ok="true"] .ojcu-result { color: var(--dsw-alias-state-success-primary); }
      .ojcu-packages summary { padding: 4px 0; }
      .ojcu-package-list { padding-top: 8px; }
      .ojcu-package { gap: 8px; }
      .ojcu-method { display: grid; gap: 3px; margin-inline-start: 20px; overflow-wrap: anywhere; }
      .ojcu-status { display: grid; gap: 9px; padding-top: 10px; }
      .ojcu-statushead strong { font-weight: 550; }
      .ojcu-steps { display: flex; gap: 5px; }
      .ojcu-step { flex: 1 1 0; min-width: 0; display: grid; align-content: start; gap: 5px;
        color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .ojcu-step[data-state="active"] { color: var(--dsw-alias-state-business-primary); font-weight: 600; }
      .ojcu-track { display: block; height: 5px; overflow: hidden; border-radius: 10px; background: var(--dsw-alias-interactive-bg-active); }
      .ojcu-fill { display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-state-business-primary); }
      .ojcu-step[data-state="done"] .ojcu-fill { opacity: .65; }
      .ojcu-indeterminate { width: 38%; animation: ojcu-travel 1.7s ease-in-out infinite alternate; }
      @keyframes ojcu-travel { from { transform: translateX(0); } to { transform: translateX(163%); } }
      @media (prefers-reduced-motion: reduce) { .ojcu-indeterminate { animation: none; } }
      .ojcu-result svg { color: var(--dsw-alias-state-success-primary); }
      .ojcu-error { display: grid; gap: 6px; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
      @container (max-width: 470px) { .ojcu-fields { grid-template-columns: 1fr; } }
    `

    async function api(path, payload) {
      const options = payload === undefined ? {} : {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
      }
      const response = await fetch(base + path, { cache: 'no-store', ...options })
      if (!response.ok) throw new Error((await response.text()) || 'HTTP ' + response.status)
      return response.json()
    }

    function Progress({ job, platform, t }) {
      const { phase, tasks } = job
      const fetchKey = { builtin: 'fetchBuiltin', local: 'fetchLocal' }[job.mode] || 'fetch'
      const stepKey = step => step === 'fetch' ? fetchKey : step
      const title = t(stepKey(phase), { platform })
      const phases = job.mode === 'builtin' ? buildSteps.filter(step => step !== 'build') : buildSteps
      const index = phases.indexOf(phase)
      const steps = index < 0 ? [phase] : phases
      const detail = tasks ? t('tasks', tasks) : index < 0 ? '' : t('step', { step: index + 1, total: steps.length })
      return h('div', { className: 'ojcu-status' },
        h('div', { className: 'ojcu-statushead' },
          h('strong', { role: 'status' }, title),
          detail && h('span', { className: 'ojcu-count' }, detail)),
        h('div', { className: 'ojcu-steps' }, steps.map((step, i) => {
          const active = step === phase
          const done = i < index
          const state = active ? 'active' : done ? 'done' : 'pending'
          const progress = active ? { role: 'progressbar', 'aria-label': title,
            ...(tasks && { 'aria-valuemin': 0, 'aria-valuemax': tasks.total, 'aria-valuenow': tasks.done, 'aria-valuetext': detail }) } : {}
          return h('div', { key: step, className: 'ojcu-step', 'data-state': state },
            h('span', { className: 'ojcu-track', ...progress },
              (done || active) && h('span', { className: 'ojcu-fill' + (active && !tasks ? ' ojcu-indeterminate' : ''),
                style: active && tasks ? { width: (tasks.done / tasks.total * 100) + '%' } : undefined })),
            index >= 0 && h('span', { 'aria-current': active ? 'step' : undefined }, t(stepKey(step) + 'Label')))
        })))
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
    // The global plugin page can be opened after the main conversation has unmounted.
    let lastMainSession = null
    const headerChanges = new EventTarget()
    function subscribeHeaders(update) {
      headerChanges.addEventListener('change', update)
      return () => headerChanges.removeEventListener('change', update)
    }
    function PreviewHeader({ sessionId }) {
      const ref = React.useRef(null)
      React.useLayoutEffect(() => {
        const node = ref.current
        if (sessionId) lastMainSession = sessionId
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
      const key = packageName + '.preview.chat.' + sessionId
      const [pref, setPref] = React.useState(() => readPreference(key) ?? {})
      const [legacy] = React.useState(() => readPreference(packageName + '.preview.bounds'))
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

    function DecisionsSettings({ initial, t }) {
      const [form, setForm] = React.useState(initial)
      const [saved, setSaved] = React.useState(initial)
      const [secret, setSecret] = React.useState('')
      const [clear, setClear] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState(null)
      const update = patch => { setMessage(null); setForm({ ...form, ...patch }) }
      const keepKey = saved.hasKey && form.endpoint.trim() === saved.endpoint
      async function submit(event) {
        event.preventDefault()
        setBusy(true)
        setMessage(null)
        try {
          const { enabled, provider, endpoint, model } = form
          const next = await api('decisions', { enabled, provider, endpoint, model,
            ...(secret ? { apiKey: secret } : keepKey && clear ? { apiKey: '' } : {}) })
          setSaved(next); setForm(next); setSecret(''); setClear(false)
          setMessage({ text: t('savedDecisions') })
        } catch (error) { setMessage({ error: true, text: error.message }) }
        finally { setBusy(false) }
      }
      return h('form', { className: 'ojcu-section', onSubmit: submit, 'aria-label': 'Decisions' },
        h('h4', null, 'Decisions'),
        h('fieldset', { className: 'ojcu-controls', disabled: busy },
          h('label', { className: 'ojcu-toggle' }, h('input', { type: 'checkbox', role: 'switch', checked: form.enabled,
            onChange: e => update({ enabled: e.target.checked }) }), t('decisionsOn')),
          h('div', { className: 'ojcu-fields' },
            h('label', null, t('endpoint'), h(Input, { value: form.endpoint, required: form.enabled, type: 'url',
              spellCheck: false, onChange: e => update({ endpoint: e.target.value }) })),
            h('label', null, t('protocol'), h('select', { value: form.provider, onChange: e => update({ provider: e.target.value }) },
              ['chat', 'responses', 'decisions', 'systemone'].map(v => h('option', { key: v, value: v }, v))))),
          h('label', null, t('modelName'), h(Input, { value: form.model, required: form.enabled,
            onChange: e => update({ model: e.target.value }) })),
          h('label', null, 'API Key', h(Input, { type: 'password', autoComplete: 'new-password', value: secret,
            placeholder: keepKey && !clear ? t('savedKey') : '', onChange: e => { setSecret(e.target.value); setMessage(null) } })),
          keepKey && !secret && h('label', { className: 'ojcu-toggle' }, h('input', { type: 'checkbox', checked: clear,
            onChange: e => { setClear(e.target.checked); setMessage(null) } }), t('removeKey')),
          h('div', { className: 'ojcu-actions' }, h(Button, { type: 'submit', variant: 'primary' }, t('saveDecisions')),
            message && h('span', { role: message.error ? 'alert' : 'status' }, message.text))))
    }

    function CompileSettings({ prefs, onSave, t }) {
      const [rows, setRows] = React.useState([])
      const [expanded, setExpanded] = React.useState(false)
      const [revision, refresh] = React.useReducer(n => n + 1, 0)
      const [loading, setLoading] = React.useState(false)
      const [error, setError] = React.useState('')
      const [saving, setSaving] = React.useState(false)
      React.useEffect(() => {
        if (!expanded) return
        let alive = true
        setLoading(true)
        setError('')
        api('compile', { action: 'list' }).then(items => {
          if (alive) setRows(items)
        }).catch(e => { if (alive) setError(e.message) })
          .finally(() => { if (alive) setLoading(false) })
        return () => { alive = false }
      }, [expanded, revision])
      async function save(change) {
        setSaving(true)
        try { onSave(await api('compile', change)); setError('') }
        catch (e) { setError(e.message) }
        finally { setSaving(false) }
      }
      const toggle = (label, checked, action, id) => h('label', { className: 'ojcu-toggle' },
        h('input', { type: 'checkbox', role: 'switch', checked, disabled: saving,
          onChange: e => save({ action, id, enabled: e.target.checked }) }), label)
      const groups = new Map()
      for (const row of rows) {
        const name = row.program_id.split('.')[0]
        if (!groups.has(name)) groups.set(name, [])
        groups.get(name).push(row)
      }
      return h('section', { className: 'ojcu-section', 'aria-label': 'Compile' },
        h('h4', null, 'Compile'), toggle(t('compileOn'), prefs.enabled, 'toggle'),
        h('details', { className: 'ojcu-packages', onToggle: e => setExpanded(e.currentTarget.open) },
          h('summary', null, t('packages')),
          h('div', { className: 'ojcu-package-list' },
            h('div', { className: 'ojcu-actions' }, h(Button, { type: 'button', size: 'sm', variant: 'outline',
              disabled: loading, onClick: refresh }, t('refreshPackages'))),
            loading && h('span', { role: 'status' }, t('loading')),
            !error && !loading && rows.length === 0 && h('span', { className: 'ojcu-meta' }, t('noPackages')),
            ...Array.from(groups, ([name, methods]) => h('div', { key: name, className: 'ojcu-package' },
              toggle(name, !(prefs.packages || []).includes(name), 'package', name),
              ...methods.map(row => h('div', { key: row.program_id, className: 'ojcu-method' },
                toggle(row.program_id, !prefs.hidden.includes(row.program_id), 'method', row.program_id),
                h('span', { className: 'ojcu-meta', title: row.version }, row.version.slice(0, 8), ' · ', row.when_to_use))))))),
        error && h('span', { role: 'alert', className: 'ojcu-error' }, error))
    }

    function ActiveRuntime({ active, t }) {
      const rows = active ? [
        [t('mode'), t(active.mode === 'builtin' ? 'builtin' : active.mode === 'local' ? 'local' : 'git')],
        [t('sdkVersion'), active.version], [t('location'), active.repository], [t('branch'), active.branch],
        [t('commit'), active.commit], [t('fingerprint'), active.mode === 'local' && active.fingerprint],
        [t('runtimePath'), active.directory], [t('driver'), active.driver],
      ] : []
      return h('section', { className: 'ojcu-runtime' }, h('h5', null, t('runtime')),
        active ? h(React.Fragment, null,
          h('dl', null, rows.filter(([, value]) => value).map(([label, value]) => h(React.Fragment, { key: label },
            h('dt', null, label), h('dd', null, value)))),
          active.dirty && h('span', { className: 'ojcu-meta' }, t('dirty'))) : h('span', null, t('firstUse')))
    }

    function SourceSettings({ state, changed, t }) {
      const settings = state.settings || {}
      const [form, setForm] = React.useState(() => {
        const source = settings.source === 'local' ? 'local' : 'git'
        return { source, repository: source === 'git' && settings.repository || publicSource.repository,
          branch: source === 'git' && settings.branch || publicSource.branch,
          path: settings.path || (source === 'local' && settings.repository) || '' }
      })
      const [pending, setPending] = React.useState('')
      const [tip, setTip] = React.useState(null)
      const [error, setError] = React.useState('')
      const update = values => { setForm({ ...form, ...values }); setTip(null); setError('') }
      const local = form.source === 'local'
      const payload = local ? { source: 'local', path: form.path.trim() }
        : { source: 'git', repository: form.repository.trim(), branch: form.branch.trim() }
      const complete = local ? Boolean(payload.path) : Boolean(payload.repository && payload.branch)
      const busy = state.job.busy || Boolean(pending)
      async function run(action) {
        setPending(action)
        setError('')
        setTip(null)
        try {
          const result = await api(action, action === 'restore' ? {} : payload)
          if (action === 'check') setTip(result)
          else changed(result)
        } catch (problem) { setError(problem.message) }
        finally { setPending('') }
      }
      const field = (name, icon) => h('label', null, t(name), h(Input, {
        name, icon, required: true, value: form[name], spellCheck: false, autoCapitalize: 'none',
        onChange: e => update({ [name]: e.target.value }),
      }))
      const tipRef = tip?.fingerprint || tip?.commit
      const tipKey = { current: 'tipCurrent', available: 'tipAvailable', uninstalled: 'tipEmpty', differentSource: 'tipSource' }
      const job = state.job
      return h('section', { className: 'ojcu-section', 'aria-label': t('sourceTitle') },
        h('h4', null, t('sourceTitle')), h('span', { className: 'ojcu-meta' }, t('sourceScope')),
        h('form', { onSubmit: event => { event.preventDefault(); if (!busy && complete) void run('sync') } },
          h('fieldset', { disabled: busy, className: 'ojcu-controls' },
            h('label', null, t('sourceType'), h('select', { name: 'source', value: form.source, onChange: e => update({ source: e.target.value }) },
              h('option', { value: 'git' }, t('git')), h('option', { value: 'local' }, t('local')))),
            local
              ? h(React.Fragment, null, field('path'), h('span', { className: 'ojcu-meta' }, t('localHint')))
              : h('div', { className: 'ojcu-fields' }, field('repository'), field('branch', h(IconBranchOutlineRegular, { size: 14 }))),
            h('div', { className: 'ojcu-actions' },
              h(Button, { type: 'submit', variant: 'primary', disabled: !complete || busy,
                icon: h(IconRefreshOutlineRegular, { size: 16 }) },
              t(pending === 'sync' || job.busy ? 'syncing' : job.error ? 'retrySync' : 'installSource')),
              h(Button, { type: 'button', variant: 'outline', disabled: !complete || busy, onClick: () => run('check') },
                t(pending === 'check' ? 'checkBusy' : 'checkNow'))))),
        job.busy && h(Progress, { job, platform: state.platform === 'win32' ? 'Windows' : 'macOS', t }),
        tip && h('div', { className: 'ojcu-result', role: 'status' }, t(tipKey[tip.comparison]),
          tipRef && h('code', { title: tipRef }, tipRef.slice(0, 12))),
        !tip && !pending && (job.phase === 'current' || job.phase === 'updated') &&
          h('div', { className: 'ojcu-result', role: 'status' }, h(IconCheckCircleOutlineRegular, { size: 16 }), t(job.phase)),
        job.error && h('div', { className: 'ojcu-error', role: 'alert' },
          h('strong', null, t('failed') + ' · ' + t(job.phase + 'Label')), h('span', null, job.error),
          state.log && h('span', { className: 'ojcu-log' }, t('log'), ' ', h('code', null, state.log))),
        error && h('div', { className: 'ojcu-error', role: 'alert' }, error),
        h(ActiveRuntime, { active: state.active, t }),
        h('div', { className: 'ojcu-actions' }, h(Button, { type: 'button', variant: 'outline',
          disabled: busy, onClick: () => run('restore') }, t(pending === 'restore' ? 'restoring' : 'restore'))))
    }

    function RuntimeHealth({ platform, sessionId, runtimeKey, onPreparing, changed, t }) {
      const [check, setCheck] = React.useState('')
      const [permission, setPermission] = React.useState(null)
      const [diagnostics, setDiagnostics] = React.useState(null)
      const [resetting, setResetting] = React.useState(false)
      const [resetResult, setResetResult] = React.useState(null)
      const currentCheck = React.useRef(0)
      const previousRuntime = React.useRef(runtimeKey)
      React.useEffect(() => {
        // A first-use probe installs the SDK it then inspects. Keep that result
        // when its runtime first appears, and discard results from replaced SDKs.
        if (previousRuntime.current && previousRuntime.current !== runtimeKey) {
          ++currentCheck.current
          setCheck(''); setPermission(null); setDiagnostics(null); setResetResult(null)
        }
        previousRuntime.current = runtimeKey
      }, [runtimeKey])
      async function inspect(kind) {
        const id = ++currentCheck.current
        setCheck(kind)
        if (!runtimeKey) onPreparing(true)
        setResetResult(null)
        const result = kind === 'permissions' ? setPermission : setDiagnostics
        result(null)
        try {
          const value = await api(kind, kind === 'diagnostics' && sessionId ? { session: sessionId } : {})
          if (currentCheck.current !== id) return
          if (kind === 'diagnostics') { setDiagnostics({ checks: value.checks }); return }
          if (value.platform === 'windows') {
            setPermission({ text: t(value.ready ? 'ready' : 'unlock'), error: !value.ready })
            return
          }
          const missing = []
          if (!value.accessibility || value.input === false) missing.push(t('accessibility'))
          if (!value.screenCapture) missing.push(t('screenCapture'))
          setPermission({ text: missing.length ? t('grant') + ' ' + missing.join(' / ') : t('granted'), error: missing.length > 0 })
        } catch (problem) { if (currentCheck.current === id) result({ error: true, text: problem.message }) }
        finally {
          if (currentCheck.current === id) {
            setCheck('')
            if (!runtimeKey) onPreparing(false)
          }
        }
      }
      async function reset() {
        ++currentCheck.current
        setResetting(true)
        if (check) onPreparing(false)
        setCheck(''); setPermission(null); setDiagnostics(null); setResetResult(null)
        try {
          changed(await api('reset', {}))
          setResetResult({ text: t('resetDone') })
        } catch (problem) { setResetResult({ error: true, text: problem.message }) }
        finally { setResetting(false) }
      }
      const message = item => item && h('div', { className: item.error ? 'ojcu-error' : 'ojcu-meta',
        role: item.error ? 'alert' : 'status' }, item.text)
      const windows = platform === 'win32'
      const permissionButton = check === 'permissions' ? (windows ? 'checkingDesktop' : 'checking') : (windows ? 'desktop' : 'permissions')
      return h('section', { className: 'ojcu-section', 'aria-label': t('checks') },
        h('h4', null, t('checks')),
        platform && h('div', { className: 'ojcu-actions' },
          h(Button, { type: 'button', variant: 'outline', disabled: resetting || Boolean(check), onClick: () => inspect('permissions'),
            icon: h(IconShieldOutlineRegular, { size: 16 }) }, t(permissionButton)),
          h(Button, { type: 'button', variant: 'outline', disabled: resetting || Boolean(check), onClick: () => inspect('diagnostics') },
            t(check === 'diagnostics' ? 'runningChecks' : 'runChecks'))),
        message(permission),
        diagnostics && (diagnostics.error ? message(diagnostics) :
          h('ul', { className: 'ojcu-checks', 'aria-live': 'polite' }, diagnostics.checks.map(item =>
            h('li', { key: item.id, 'data-ok': item.ok },
              h('span', { className: 'ojcu-check-name' }, t('diagnostic_' + item.id)),
              h('span', { className: item.ok ? 'ojcu-result' : 'ojcu-error' }, t(item.ok ? 'passed' : 'failedCheck')),
              h('span', { className: 'ojcu-count' }, item.durationMs + ' ms'),
              item.detail && h('span', { className: 'ojcu-check-detail' }, item.detail))))),
        h('div', { className: 'ojcu-reset' },
          h(Button, { type: 'button', variant: 'outline', disabled: resetting, onClick: reset }, t(resetting ? 'resetting' : 'reset')),
          h('span', { className: 'ojcu-meta' }, t('resetHint'))),
        message(resetResult))
    }

    function DebugPanel({ visible, sessionId, t }) {
      const [monitorError, setMonitorError] = React.useState('')
      const openMonitor = async () => {
        try {
          await api('monitor', { session: sessionId ?? lastMainSession, language: t('monitorLanguage') })
          setMonitorError('')
        } catch (e) { setMonitorError(e.message) }
      }
      const [state, setState] = React.useState(null)
      const [preparing, setPreparing] = React.useState(false)
      const [error, setError] = React.useState('')
      const [revision, refresh] = React.useReducer(n => n + 1, 0)
      React.useEffect(() => {
        if (!visible) return
        let alive = true, timer
        async function read() {
          try {
            const next = await api('status')
            if (!alive) return
            setState(next); setError('')
            if (next.job.busy || (preparing && !next.active)) timer = setTimeout(read, 600)
          } catch (problem) { if (alive) setError(problem.message) }
        }
        void read()
        return () => { alive = false; clearTimeout(timer) }
      }, [visible, revision, preparing])
      const preparation = running => { setPreparing(running); if (!running) refresh() }
      const changed = next => { if (next?.job) setState(next); refresh() }
      const active = state?.active
      const key = active && [active.mode, active.directory, active.fingerprint || active.commit].join('/')
      return h('div', { className: 'ojcu-body' },
        h('section', { className: 'ojcu-section' },
          h('div', { className: 'ojcu-actions' }, h(Button, { type: 'button', variant: 'outline', onClick: openMonitor }, t('monitor'))),
          monitorError && h('span', { role: 'alert', className: 'ojcu-error' }, monitorError)),
        error && h('div', { className: 'ojcu-error', role: 'alert' }, error,
          h(Button, { size: 'sm', variant: 'outline', onClick: refresh }, t('retry'))),
        !state && !error && h('span', { role: 'status' }, t('loading')),
        state && h(SourceSettings, { state, changed, t }),
        state?.decisions?.supported && h(DecisionsSettings, { key: 'decisions/' + key, initial: state.decisions, t }),
        state?.compile?.supported && h(CompileSettings, { key: 'compile/' + key, prefs: state.compile, t,
          onSave: prefs => setState(previous => ({ ...previous, compile: prefs })) }),
        h(RuntimeHealth, { runtimeKey: key, platform: state?.platform, sessionId, onPreparing: preparation, changed, t }))
    }

    function Settings({ t, sessionId }) {
      const [visited, setVisited] = React.useState(false)
      const [visible, setVisible] = React.useState(false)
      return h(React.Fragment, null, h('style', null, styles),
        h('details', { id: panelId, className: 'ojcu', onToggle(event) {
          const open = event.currentTarget.open
          setVisible(open)
          if (open) setVisited(true)
        } }, h('summary', null, 'Debug'), visited && h(DebugPanel, { visible, sessionId, t })))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const namespace = 'openjiuwen-computer-use'
        ctx.effect(() => ctx.locale.register(namespace, copy))
        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities', id: packageName, order: -6,
        }, PreviewHeader))
        ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
          name: 'conversation.input.overlay', id: packageName, locale: namespace,
        }, ({ sessionId, t }) => h(ConversationPreview, { key: sessionId, sessionId, t })))
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: packageName, locale: namespace,
        }, Settings))
        ctx.slots.inject('plugins.detail.actions', () => ctx.slots.register({
          name: 'plugins.detail.actions', id: packageName, locale: namespace,
        }, ({ subject, t }) => {
          if (subject.kind !== 'bundle' || subject.pkg.name !== packageName || !subject.pkg.enabled) return null
          return h(Button, { variant: 'outline', size: 'sm', onClick: () => {
            const panel = document.getElementById(panelId)
            if (panel) {
              panel.open = true
              panel.scrollIntoView({ block: 'center' })
              panel.querySelector('summary').focus({ preventScroll: true })
            }
          } }, 'Debug')
        }))
      },
    }
  },
})
