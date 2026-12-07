import { createMcpToolDefinition } from '@deepseek-ai/dsh-mcp-client'
import tools from './builtin-tools.json' with { type: 'json' }
import { Sessions } from './sessions.js'

export const name = 'openjiuwen-computer-use'
export const inject = ['tools']

export function apply(ctx) {
  const sessions = new Sessions()
  const standalone = Symbol('standalone')
  const unregister = []
  try {
    for (const tool of tools) {
      unregister.push(ctx.tools.register(createMcpToolDefinition(ctx, {
        ...tool, rawName: tool.name,
        call: (args, execution) => sessions.call(execution.agent?.session.id ?? standalone, tool, args, execution.signal),
      })))
    }
  } catch (error) {
    for (const remove of unregister) remove()
    throw error
  }
  ctx.inject(['connection'], web => {
    web.connection.fetch.register({
      path: '/api/' + name + '/preview', methods: ['GET'], requestBody: 'buffered',
      fetch: request => {
        const query = new URL(request.url).searchParams, key = query.get('session')
        if (!key) return new Response('Expected a conversation', { status: 400 })
        return sessions.previews.response(key, query.get('frames') !== '0', request.signal)
      },
    })
  })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/end') sessions.previews.end(session.id)
  }, { global: true })
  ctx.on('session/disposed', session => { void sessions.release(session.id).catch(error => ctx.logger?.warn(error.message)) }, { global: true })
  ctx.on('dispose', async () => {
    for (const remove of unregister) remove()
    await sessions.close()
  })
}
