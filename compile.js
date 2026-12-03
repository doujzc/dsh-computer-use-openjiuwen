import { randomUUID } from 'node:crypto'
import { scrubbedParentEnv } from '@deepseek-ai/dsh-subprocess'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { checkoutPython } from './sessions.js'

export function textResult(raw) {
  return { ...raw, content: (raw.content || []).filter(b => b.type === 'text') }
}

export async function compiler(checkout, library, request, { model, desktop, signal } = {}) {
  signal?.throwIfAborted()
  const child = spawn(checkoutPython(checkout), ['-I', fileURLToPath(new URL('./compile_bridge.py', import.meta.url)), library],
    { cwd: checkout, env: scrubbedParentEnv(), windowsHide: true, signal, stdio: ['pipe', 'pipe', 'pipe'] })
  let error = ''
  child.stderr.setEncoding('utf8').on('data', chunk => { error = (error + chunk).slice(-1800) })
  const lines = createInterface({ input: child.stdout })
  const exit = new Promise(resolve => {
    child.once('error', e => { error = e.message; resolve(-1) })
    child.once('close', resolve)
  })
  child.stdin.on('error', () => {}) // Child exit is reported through exit.
  const send = data => child.stdin.write(JSON.stringify(data) + '\n')
  try {
    send(request)
    for await (const line of lines) {
      const message = JSON.parse(line)
      if ('error' in message) throw new Error(message.error)
      if ('result' in message) return message.result
      try {
        const value = message.model ? await model(message.model) : await desktop(message.desktop)
        send({ value })
      } catch (e) { send({ error: e.message }) }
    }
    await exit
    throw new Error(error || 'Compile worker stopped')
  } finally { lines.close(); child.stdin.end(); child.kill() }
}

export async function invokeModel(ctx, execution, messages) {
  const route = execution.agent.model.current()
  if (!route) throw new Error('Select a conversation model')
  const call = await ctx.llm.prepareCall(route, execution.signal)
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n')
  const input = messages.filter(m => m.role === 'user').map(m => ({
    id: randomUUID(), role: 'user', content: [{ type: 'text', text: m.content }], source: { kind: 'user' },
  }))
  let text = ''
  for await (const chunk of call.stream({ ...call.config, system, messages: input, sessionId: execution.agent.session.id, signal: execution.signal })) {
    if (chunk.type === 'text-delta') text += chunk.text
  }
  return text
}
