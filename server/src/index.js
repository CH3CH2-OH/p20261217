import os from 'node:os'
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
import { createFunloomShop } from './funloomShop.js'
import { createBroadcastScheduler } from './broadcastSchedule.js'
import { createRecordingCatalog } from './recordingCatalog.js'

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
const recordDir = path.join(root, 'data', 'recordings')
const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'data', 'recordingChoices.json') })
const relay = await startRelay({
  rtmpPort,
  httpPort: mediaHttpPort,
  storeDir: path.join(root, 'data', 'media-server'),
  recordDir,
  shouldRecord: () => store.loadSchedule().saveVideo === true,
  livePath: () => {
    const key = store.loadGuhwoo().streamKey
    return key ? `/live/${key}` : ''
  },
})
relay.sync()
const room = createLiveRoom({
  openSession: (config) => gateway.openSession({
    ...config,
    rtmpUrl: buildRtmpUrl(config.ingestHost, config.streamKey, Number(config.ingestPort) || rtmpPort),
  }),
  hostName: () => store.publicGuhwoo().hostName,
})
const allowedOrigins = (process.env.LIVE_ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map((item) => item.trim()).filter(Boolean)
const funloomLogin = createFunloomLogin(store, { viewersFile: path.join(root, 'data', 'viewers.json') })
let broadcastGift = () => {}
let addContribution = () => {}
const shop = createFunloomShop(store, funloomLogin, {
  productsFile: path.join(root, 'data', 'products.json'),
  allowedOrigins,
  broadcast: (event) => broadcastGift(event),
  onContribution: (entry) => addContribution(entry.playerId, entry.amount),
})
const scheduler = createBroadcastScheduler({
  loadSchedule: () => store.loadSchedule(),
  getStatus: () => room.getState().status,
  start: () => room.start(store.loadGuhwoo()),
  stop: () => room.stop(),
})
scheduler.start()
let broadcastOpen = false
room.subscribe((event) => {
  if (event.type !== 'live.state') return
  if (event.status === 'live' && !broadcastOpen) {
    broadcastOpen = true
    resetSessionStats()
    store.beginBroadcast(new Date())
  }
  if (event.status === 'idle' && broadcastOpen) {
    broadcastOpen = false
    store.finishBroadcast(new Date(), sessionStats())
    resetSessionStats()
  }
})
let publishAudience = () => {}
let sessionStats = () => ({ viewers: 0, chats: 0 })
let resetSessionStats = () => {}
const server = createApp({
  store,
  adminToken: process.env.ADMIN_TOKEN || '',
  allowedOrigins,
  room,
  voices: (apiKey) => gateway.voices(apiKey),
  assetsDir: path.join(root, 'client', 'dist'),
  media: { httpPort: mediaHttpPort, streamName: () => store.loadGuhwoo().streamKey },
  funloomLogin,
  shop,
  scheduler,
  onScheduleSaved: () => {
    relay.sync()
    publishAudience()
  },
  catalog,
})
const hub = attachHub(server, {
  room,
  allowedOrigins,
  viewer: (token) => funloomLogin.viewer(token),
  virtualOnline: () => store.loadSchedule().virtualOnline,
  chargeDanmaku: (token, body) => shop.danmaku(token, body),
})
publishAudience = hub.publishAudience
broadcastGift = hub.broadcast
addContribution = hub.addContribution
sessionStats = hub.sessionStats
resetSessionStats = hub.resetSessionStats
const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '0.0.0.0'
server.listen(port, host, () => {
  const addresses = Object.values(os.networkInterfaces()).flat().filter((entry) => entry && (entry.family === 'IPv4' || entry.family === 4) && !entry.internal)
  const urls = addresses.map((entry) => `http://${entry.address}:${port}`)
  console.log(urls.length ? `局域网可访问 ${urls.join('、')}` : `listening on ${host}:${port}`)
})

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
