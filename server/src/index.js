import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { createConfigStore } from './configStore.js'
import { createLiveRoom } from './liveRoom.js'
import { createGuhwooGateway, reconnectDelays } from './guhwoo.js'
import { createApp } from './http.js'
import { attachHub } from './hub.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
const gateway = createGuhwooGateway({
  fetch: globalThis.fetch,
  connectSocket(url) {
    return resilient(url)
  },
})
const room = createLiveRoom({ openSession: (config) => gateway.openSession(config) })
const allowedOrigins = (process.env.LIVE_ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map((item) => item.trim()).filter(Boolean)
const server = createApp({
  store,
  adminToken: process.env.ADMIN_TOKEN || '',
  allowedOrigins,
  room,
  voices: (apiKey) => gateway.voices(apiKey),
  assetsDir: path.join(root, 'client', 'dist'),
})
attachHub(server, { room, allowedOrigins })
server.listen(Number(process.env.PORT || 3000))

function resilient(url) {
  let socket = open(url)
  let attempt = 0
  const messageHandlers = new Set()
  const closeHandlers = new Set()
  function open(target) {
    const ws = new WebSocket(target)
    ws.on('message', (data) => {
      for (const handler of messageHandlers) handler(data.toString())
    })
    ws.on('close', () => {
      if (attempt >= reconnectDelays.length) {
        for (const handler of closeHandlers) handler()
        return
      }
      const delay = reconnectDelays[attempt]
      attempt += 1
      setTimeout(() => { socket = open(target) }, delay)
    })
    return ws
  }
  return {
    send(text) { socket.send(text) },
    close() { attempt = reconnectDelays.length; socket.close() },
    onMessage(fn) { messageHandlers.add(fn) },
    onClose(fn) { closeHandlers.add(fn) },
  }
}

async function shutdown() {
  const state = room.getState()
  if (state.status !== 'idle' && state.host) await room.stop(state.host.id).catch(() => {})
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
