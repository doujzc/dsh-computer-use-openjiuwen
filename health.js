import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { firstFreshNativeFrame } from './preview.js'
import { checkoutPython } from './sessions.js'

const probeFile = fileURLToPath(new URL('./health_probe.py', import.meta.url))
const probe = readFileSync(probeFile, 'utf8') + '\nprint(marker + json.dumps(check(computer, json.loads(request))))'
const ids = ['mcp', 'accessibility', 'screenshot', 'preview']

function message(error) {
  return String(error?.message || error).replace(/\s+/gu, ' ').trim().slice(0, 240)
}

async function runProbe(client, tool, request, signal) {
  const marker = 'DSH diagnostic ' + randomUUID() + ' '
  // exec has its own globals, including builtins. The agent can keep its
  // variables and its existing Computer across every diagnostic.
  const code = `exec(${JSON.stringify(probe)}, {"__name__": "dsh_health", "computer": computer, "print": print, "marker": ${JSON.stringify(marker)}, "request": ${JSON.stringify(JSON.stringify(request))}})`
  const result = await client.callTool({ name: tool.name, arguments: { code, title: 'Computer Use diagnostics' } },
    { signal, timeout: 30000, toolDefinition: tool })
  const content = result.content || []
  if (result.isError) {
    const lines = content.findLast(block => block.type === 'text')?.text?.trim().split('\n') || []
    const reason = lines.findLast(line => /^(?:\w*(?:Error|Exception):|Native cleanup:)/u.test(line))
    throw new Error(reason || lines[0] || 'The SDK could not complete the read')
  }
  for (const block of content) {
    if (block.type !== 'text') continue
    const line = block.text.split('\n').find(line => line.startsWith(marker))
    if (line) return { value: JSON.parse(line.slice(marker.length)), content }
  }
  throw new Error('The MCP worker did not return the diagnostic receipt')
}

function decodeImage(checkout, format, data, signal) {
  if (typeof data !== 'string' || !data) throw new Error('No image bytes were delivered')
  return new Promise((resolve, reject) => {
    const child = execFile(checkoutPython(checkout), ['-I', probeFile, format],
      { timeout: 5000, signal, windowsHide: true }, (error, stdout) => {
        if (error) reject(signal.aborted ? signal.reason : new Error(`The delivered ${format} could not be decoded`))
        else resolve(stdout.trim())
      })
    child.stdin.on('error', () => {}) // A canceled or failed decoder can close its end first.
    child.stdin.end(Buffer.from(data, 'base64'))
  })
}

export async function runDiagnostics(sessions, key, checkout, catalog, signal, decisions) {
  const checks = new Map()
  const total = AbortSignal.timeout(65000)
  const deadline = signal ? AbortSignal.any([signal, total]) : total
  const started = performance.now()
  const tool = catalog?.find(item => item.name === 'computer_use')
  const record = (id, ok, detail, since) =>
    checks.set(id, { id, ok, detail, durationMs: Math.round(performance.now() - since) })
  try {
    if (!tool) throw new Error('The active SDK does not publish computer_use')
    await sessions.diagnose(key, checkout, deadline, async ({ key: sessionKey, client, signal: owned }) => {
      async function measure(id, ms, operation) {
        const since = performance.now(), timeout = AbortSignal.timeout(ms)
        const bounded = AbortSignal.any([owned, timeout])
        try {
          bounded.throwIfAborted()
          const evidence = await operation(bounded)
          bounded.throwIfAborted()
          record(id, true, evidence, since)
          return true
        } catch (error) {
          const detail = timeout.aborted && id === 'preview'
            ? 'No new live frame from the selected window within 8 s'
            : timeout.aborted ? `Timed out after ${ms / 1000} s` : message(error)
          record(id, false, detail, since)
          return false
        }
      }
      const execute = (request, bounded) => runProbe(client, tool, request, bounded)
      if (!await measure('mcp', 10000, async bounded => {
        const { value } = await execute({ operation: 'connect' }, bounded)
        if (value !== 'ready') throw new Error('MCP worker did not acknowledge the probe')
        return 'computer_use worker responded'
      })) throw new Error('MCP worker unavailable')

      let target, selected = false, selectionError
      await measure('accessibility', 18000, async bounded => {
        try {
          const preferred = sessions.previews.lastSourceName(sessionKey)
          const choice = await execute({ operation: 'choose', preferred }, bounded)
          target = choice.value
          if (!target?.previewName) throw new Error('No visible application window')
        } catch (error) { selectionError = message(error); throw error }
        const { value } = await execute({ operation: 'accessibility', target }, bounded)
        selected = true
        if (!Number.isSafeInteger(value)) throw new Error('No captured accessibility node in this window')
        return `Captured accessibility node ${value}`
      })
      await measure('screenshot', 18000, async bounded => {
        const { content, value } = await execute({ operation: 'screenshot', target: target || null }, bounded)
        if (value !== true) throw new Error('No screenshot receipt')
        if (target) selected = true
        const image = content.find(block => block.type === 'image' && block.mimeType === 'image/png')
        const size = await decodeImage(checkout, 'PNG', image?.data, bounded)
        return `${target ? 'Window' : 'Desktop'} · PNG · ${size} px`
      })
      await measure('preview', 8000, async bounded => {
        if (!selected) throw new Error(selectionError || 'No application window could be observed')
        const data = await firstFreshNativeFrame(client, target.previewName, bounded)
        const size = await decodeImage(checkout, 'JPEG', data, bounded)
        return `Live frame · JPEG · ${size} px`
      })
    }, decisions)
  } catch (error) {
    for (const id of ids) {
      if (!checks.has(id)) record(id, false, total.aborted ? 'Diagnostics timed out' : message(error), started)
    }
  }
  return { checks: ids.map(id => checks.get(id)) }
}
