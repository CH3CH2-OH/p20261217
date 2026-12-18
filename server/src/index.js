import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { buildRtmpUrl, createConfigStore } from './configStore.js'
import { createLiveRoom } from './liveRoom.js'
import { createGuhwooGateway, reconnectDelays } from './guhwoo.js'
import { createApp } from './http.js'
import { attachHub } from './hub.js'
import { startRelay } from './relay.js'
import { createFunloomLogin } from './funloomLogin.js'
import { createBroadcastScheduler } from './broadcastSchedule.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
const gateway = createGuhwooGateway({
  fetch: globalThis.fetch,
  connectSocket(url) {
    return resilient(url)
  },
})
const rtmpPort = Number(process.env.RTMP_PORT || 1935)
const mediaHttpPort = Number(process.env.MEDIA_HTTP_PORT || 8000)
startRelay({ rtmpPort, httpPort: mediaHttpPort, storeDir: path.join(root, 'data', 'media-server') })
const room = createLiveRoom({
  openSession: (config) => gateway.openSession({
    ...config,
    rtmpUrl: buildRtmpUrl(config.ingestHost, config.streamKey, Number(config.ingestPort) || rtmpPort),
  }),
})
const allowedOrigins = (process.env.LIVE_ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map((item) => item.trim()).filter(Boolean)
const funloomLogin = createFunloomLogin(store, { viewersFile: path.join(root, 'data', 'viewers.json') })
const scheduler = createBroadcastScheduler({
  loadSchedule: () => store.loadSchedule(),
  getStatus: () => room.getState().status,
  start: () => room.start(store.loadGuhwoo()),
  stop: () => room.stop(),
})
scheduler.start()
const server = createApp({
  store,
  adminToken: process.env.ADMIN_TOKEN || '',
  allowedOrigins,
  room,
  voices: (apiKey) => gateway.voices(apiKey),
  assetsDir: path.join(root, 'client', 'dist'),
  media: { httpPort: mediaHttpPort, streamName: () => store.loadGuhwoo().streamKey },
  funloomLogin,
  scheduler,
})
attachHub(server, { room, allowedOrigins, viewer: (token) => funloomLogin.viewer(token) })
server.listen(Number(process.env.PORT || 3000))

function resilient(url) {
  let socket = open(url)
  let attempt = 0
  const messageHandlers = new Set()
  const closeHandlers = new Set()
  function open(target) {
    const ws = new WebSocket(target)
    ws.on('error', () => {})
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
  scheduler.stop()
  const state = room.getState()
  if (state.status !== 'idle') await room.stop().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
