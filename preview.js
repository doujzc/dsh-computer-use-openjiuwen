// A conversation's viewer observes its existing MCP connection. Frames stay in memory.
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'

const encoder = new TextEncoder()
const previewSource = 'computer-use-preview://session/source'
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp'])

async function readNativeFrames(client, signal, show) {
  const result = await client.readResource({ uri: previewSource }, { signal, timeout: 3500, cache: 'bypass' })
  const source = JSON.parse(result.contents[0].text).url
  if (!source || signal.aborted) return
  const url = new URL(source)
  // The SDK returns a per-connection viewing credential on its own loopback listener.
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || !url.pathname.startsWith('/view/')) return
  const response = await fetch(url, { signal, redirect: 'error', cache: 'no-store' })
  if (!response.ok || !response.body) return
  const input = Readable.fromWeb(response.body)
  const lines = createInterface({ input, crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      if (signal.aborted) break
      if (show(JSON.parse(line)) === false) break
    }
  } finally { lines.close(); input.destroy() }
}

// The first record on this feed is the SDK's retained snapshot. Even a newly
// opened viewer can receive the previous application's last image there.
export async function firstFreshNativeFrame(client, expectedName, signal) {
  let sequence, generation, image
  await readNativeFrames(client, signal, frame => {
    if (!Number.isSafeInteger(frame.sequence) || !Number.isSafeInteger(frame.generation)) return
    if (sequence === undefined) {
      sequence = frame.sequence
      generation = frame.generation
      return
    }
    if (frame.sequence <= sequence || frame.generation < generation) return
    sequence = frame.sequence
    generation = frame.generation
    if (frame.available !== true || !frame.image || typeof frame.name !== 'string') return
    if (frame.name.normalize('NFC') !== expectedName.normalize('NFC')) return
    image = frame.image
    return false
  })
  signal.throwIfAborted()
  if (!image) throw new Error('No new live frame from the selected application')
  return image
}

export class Previews {
  #channels = new Map()

  lastSourceName(key) {
    return this.#channels.get(key)?.active?.image?.name || ''
  }

  #channel(key) {
    let channel = this.#channels.get(key)
    if (!channel) {
      channel = { viewers: new Set(), active: null, revision: 0 }
      this.#channels.set(key, channel)
    }
    return channel
  }

  #publish(channel) {
    channel.revision++
    for (const viewer of channel.viewers) viewer.send()
  }

  #offline(channel) {
    if (!channel.active?.live) return
    channel.active.live = false
    this.#publish(channel)
  }

  #watchMedia(channel) {
    const state = channel.active
    if (!state) return
    if (![...channel.viewers].some(viewer => viewer.frames)) {
      state.media?.abort()
      state.media = null
      this.#offline(channel)
      return
    }
    const caps = state.client.getServerCapabilities?.()
    if (state.media || !caps?.resources || caps.experimental?.['computer-use-preview']?.version !== 2) return
    const media = state.media = new AbortController()
    let received = false
    // Media flows independently of the model's tool calls. A branch without a
    // live producer can still show every screenshot its tool actually returns.
    void readNativeFrames(state.client, media.signal, frame => {
      if (channel.active !== state || media.signal.aborted) return
      received = true
      if (frame.available === false) this.#offline(channel)
      else if (frame.available) this.#frame(channel, frame.name, 'image/jpeg', frame.image, true)
    }).catch(() => {}).finally(() => {
      if (channel.active !== state || state.media !== media) return
      this.#offline(channel)
      // Reconnect a previously working stream on the next operation or viewer.
      if (received) state.media = null
    })
  }

  begin(key, client, title) {
    if (typeof key !== 'string') return
    const channel = this.#channel(key)
    if (channel.active?.client !== client) {
      channel.active?.media?.abort()
      channel.active = { client, media: null, live: false, image: null }
    }
    channel.active.title = typeof title === 'string' ? title : ''
    this.#publish(channel)
    this.#watchMedia(channel)
    return channel.active
  }

  #frame(channel, name, mimeType, data, live) {
    if (typeof data !== 'string' || !data) return
    channel.active.image = { name: typeof name === 'string' ? name : '', mimeType, data }
    channel.active.live = live
    this.#publish(channel)
  }

  result(key, state, result) {
    const channel = this.#channels.get(key)
    if (!state || channel?.active !== state || state.live) return
    const image = result?.content?.findLast(block => block.type === 'image' && imageTypes.has(block.mimeType))
    if (image) this.#frame(channel, '', image.mimeType, image.data, false)
  }

  notice(key, client, event) {
    const channel = this.#channels.get(key)
    if (!channel?.active || channel.active.client !== client) return
    if (event?.kind === 'reset') this.end(key)
    else if (event?.kind === 'frame') {
      if (event.png === null) this.#offline(channel)
      else this.#frame(channel, event.name, 'image/png', event.png, true)
    }
  }

  end(key, client) {
    const channel = this.#channels.get(key)
    if (!channel?.active || (client && channel.active.client !== client)) return
    channel.active.media?.abort()
    channel.active = null
    this.#publish(channel)
    if (!channel.viewers.size) this.#channels.delete(key)
  }

  response(key, frames, signal) {
    const channel = this.#channel(key)
    let revision = -1, previousImage, viewer
    const cleanup = () => {
      signal.removeEventListener('abort', abort)
      channel.viewers.delete(viewer)
      this.#watchMedia(channel)
      if (!channel.active && !channel.viewers.size) this.#channels.delete(key)
    }
    const abort = () => viewer.close()
    const body = new ReadableStream({
      start: controller => {
        viewer = { frames,
          send() {
            if (revision === channel.revision || controller.desiredSize <= 0) return
            revision = channel.revision
            const state = channel.active
            const message = state ? { active: true, title: state.title } : { active: false }
            if (state?.image && !state.live) message.snapshot = true
            const image = frames ? state?.image : null
            if (image !== previousImage) message.image = image ?? null
            previousImage = image
            controller.enqueue(encoder.encode('data: ' + JSON.stringify(message) + '\n\n'))
          },
          close() { cleanup(); controller.close() },
        }
        channel.viewers.add(viewer)
        if (signal.aborted) { abort(); return }
        signal.addEventListener('abort', abort, { once: true })
        viewer.send()
        this.#watchMedia(channel)
      },
      pull() { viewer.send() },
      cancel: cleanup,
    })
    return new Response(body, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' } })
  }

  close() {
    for (const channel of this.#channels.values()) {
      channel.active?.media?.abort()
      channel.active = null
      for (const viewer of [...channel.viewers]) viewer.close()
    }
    this.#channels.clear()
  }
}
