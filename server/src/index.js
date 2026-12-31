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
import { createAvatarStore } from './avatarStore.js'
import { createFunloomShop } from './funloomShop.js'
import { activeOverride, createBroadcastScheduler, currentPlan } from './broadcastSchedule.js'
import { createRecordingCatalog } from './recordingCatalog.js'
import { recordBurnAllowed, recordBurnEnabled } from './recordBurn.js'
import { createRecordBurnQueue } from './recordBurnQueue.js'
import { createBurnEnv } from './burnEnv.js'
import { burnTempDir, packFinishedFlvs } from './recordMp4.js'
import { createLiveOverlayLog } from './liveOverlayLog.js'
import { createLiveOverlayCapture } from './liveOverlayCapture.js'
import { closeQueuedSessions, unlockLiveSessions } from './liveSessions.js'
import { createReportStore } from './reportStore.js'
import { createMuteStore } from './muteStore.js'
import { createDanmakuPrefStore } from './danmakuPrefStore.js'
import { shouldSaveLive } from './recordPolicy.js'
import { createTencentModeratorFromStore } from './tencentModeration.js'
import { createLiveStatus } from './liveStatus.js'
import { createAdminUsers } from './adminUsers.js'
import { createAdminAccess } from './adminAccess.js'
import { createAdminLockout } from './adminLockout.js'
import { createAdminLoginLogs } from './adminLoginLogs.js'
import { createAdminActionLogs } from './adminActionLogs.js'
import { createViewerActivity } from './viewerActivity.js'
import { createLiveStats } from './liveStats.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
const adminAccess = createAdminAccess({ file: path.join(root, 'data', 'adminAccess.json'), allowPrivateLan: process.env.LIVE_ADMIN_ALLOW_LAN === '1' })
const adminLockout = createAdminLockout()
const adminLoginLogs = createAdminLoginLogs({ file: path.join(root, 'data', 'adminLoginLogs.json') })
const adminActionLogs = createAdminActionLogs({ file: path.join(root, 'data', 'adminActionLogs.json') })
const viewerActivity = createViewerActivity({ file: path.join(root, 'data', 'viewerActivity.json') })
const liveStats = createLiveStats({
  file: path.join(root, 'data', 'liveStats.json'),
  timeZone: () => store.loadSchedule().timezone || 'Asia/Shanghai',
})
liveStats.recoverUnfinished()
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
const liveStatus = createLiveStatus({ dataDir: path.join(root, 'data') })
const avatarsDir = path.join(root, 'data', 'avatars')
const burnQueue = createRecordBurnQueue({
  file: path.join(root, 'data', 'recordBurnQueue.json'),
  catalog,
  recordDir,
  avatarDir: avatarsDir,
  tempDir: burnTempDir(root),
  allowed: () => recordBurnAllowed({ schedule: store.loadSchedule() }),
})
const burnEnv = createBurnEnv({ projectRoot: root })
const overlayLog = createLiveOverlayLog({ recordDir })
const overlayCapture = createLiveOverlayCapture({ log: overlayLog })
function shouldCaptureOverlay() {
  return shouldSaveLive({
    schedule: store.loadSchedule(),
    liveSource: store.liveSource(),
    now: new Date(),
  })
}
const reports = createReportStore({ dataDir: path.join(root, 'data') })
const mutes = createMuteStore({ dataDir: path.join(root, 'data') })
const danmakuPrefs = createDanmakuPrefStore({ dataDir: path.join(root, 'data') })
const relay = await startRelay({
  rtmpPort,
  httpPort: mediaHttpPort,
  storeDir: path.join(root, 'data', 'media-server'),
  recordDir,
  shouldRecord: () => shouldSaveLive({
    schedule: store.loadSchedule(),
    liveSource: store.liveSource(),
    now: new Date(),
  }),
  livePath: () => {
    const key = store.loadGuhwoo().streamKey
    return key ? `/live/${key}` : ''
  },
})
relay.sync()
const billing = { read: async () => {}, ret: async () => {} }
const room = createLiveRoom({
  dialoguePolicy: 'reading',
  onSession: (sessionId) => store.rememberLiveSession('official', sessionId),
  onSessionReleased: (sessionId) => store.forgetLiveSession('official', sessionId),
  onRead: (line) => billing.read(line),
  onSettled: (line) => billing.read(line),
  onReturn: (line, reason) => { Promise.resolve(billing.ret(line, reason)).catch(() => {}) },
  openSession: (config) => {
    const liveScenes = store.prepareLiveScenes()
    if (config.gender !== '男' && config.gender !== '女') {
      throw Object.assign(new Error('请选择性别'), { status: 400 })
    }
    return gateway.openSession({
      ...config,
      scenes: liveScenes.scenes,
      startImage: liveScenes.startImage,
      rtmpUrl: buildRtmpUrl(config.ingestHost, config.streamKey, Number(config.ingestPort) || rtmpPort),
    })
  },
  hostName: () => store.publicGuhwoo().hostName,
  faceRules: () => store.liveFaceRules(),
})
let roleTestHostName = ''
const roleTest = createLiveRoom({
  playbackPath: '/media/role-test.flv',
  dialoguePolicy: 'reading',
  onSession: (sessionId) => store.rememberLiveSession('roleTest', sessionId),
  onSessionReleased: (sessionId) => store.forgetLiveSession('roleTest', sessionId),
  onRead: async () => {},
  onReturn: () => {},
  hostName: () => roleTestHostName,
  faceRules: () => roleTest.faceRules || null,
  openSession: (config) => {
    if (config.gender !== '男' && config.gender !== '女') {
      throw Object.assign(new Error('请选择性别'), { status: 400 })
    }
    return gateway.openSession({
      ...config,
      scenes: config.scenes || [],
      startImage: config.startImage || '',
      rtmpUrl: buildRtmpUrl(config.ingestHost, config.streamKey, Number(config.ingestPort) || rtmpPort),
    })
  },
})
roleTest.hostName = () => roleTest.currentHost || roleTestHostName
const account = store.loadAccount()
await closeQueuedSessions({ store, kind: 'official', apiKey: account.apiKey, closeSession: (apiKey, sessionId) => gateway.closeSession(apiKey, sessionId) })
await closeQueuedSessions({ store, kind: 'roleTest', apiKey: account.testApiKey || account.apiKey, closeSession: (apiKey, sessionId) => gateway.closeSession(apiKey, sessionId) })
liveStatus.clear()
const allowedOrigins = (process.env.LIVE_ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map((item) => item.trim()).filter(Boolean)
let kickAccount = () => {}
let kickViewers = () => {}
const avatars = createAvatarStore({ dir: avatarsDir })
const funloomLogin = createFunloomLogin(store, {
  viewersFile: path.join(root, 'data', 'viewers.json'),
  onReplaced: (id) => kickAccount(id),
  onLogin: (profile) => viewerActivity.recordLogin(profile),
  avatarStore: avatars,
})
await funloomLogin.localizeSavedAvatars()
viewerActivity.seed(funloomLogin.listPlayers())
viewerActivity.prune()
setInterval(() => viewerActivity.prune(), 60 * 60 * 1000).unref()
let broadcastGift = () => {}
let addContribution = () => {}
const shop = createFunloomShop(store, funloomLogin, {
  productsFile: path.join(root, 'data', 'products.json'),
  holdsFile: path.join(root, 'data', 'danmakuHolds.json'),
  allowedOrigins,
  broadcast: (event) => broadcastGift(event),
  onContribution: (entry) => {
    addContribution(entry.playerId, entry.amount)
    try { liveStats.recordIncome(entry.amount) } catch { /* stats must not break charging */ }
  },
  onSpend: (entry) => viewerActivity.recordSpend(entry),
})
await shop.recoverHolds()
setInterval(() => { shop.recoverHolds().catch(() => {}) }, 15000).unref()
const scheduler = createBroadcastScheduler({
  loadSchedule: () => store.loadSchedule(),
  getStatus: () => room.getState().status,
  start: () => {
    const schedule = store.loadSchedule()
    if (schedule.manualHold) store.saveSchedule({ ...schedule, manualHold: false })
    const override = activeOverride(schedule, new Date())
    if (override?.source === 'tools') throw new Error('开播时间不正确')
    if (override?.source === 'role' && !store.activateRole(override.roleId)) throw new Error('请选择已发布角色')
    const plan = currentPlan(schedule, new Date())
    if (!override && plan?.roleId && !store.activateRole(plan.roleId)) throw new Error('请选择已发布角色')
    return room.start(store.loadOfficialGuhwoo())
  },
  stop: () => room.stop(),
})
scheduler.start()
let broadcastOpen = false
let broadcastStartedAt = 0
room.subscribe((event) => {
  overlayCapture.onRoomEvent(event)
  if (event.type === 'session.closed') store.holdLiveAfterLimit(event.reason)
  if (event.type !== 'live.state') return
  if (event.status === 'starting' || event.status === 'live') {
    liveStatus.save({
      status: event.status,
      hostName: store.publicGuhwoo().hostName || '',
      stage: event.stage || '',
      stages: event.stages || [],
    })
  } else if (event.status === 'closing' || event.status === 'idle') {
    liveStatus.clear()
  }
  if (event.status === 'live' && !broadcastOpen) {
    broadcastOpen = true
    broadcastStartedAt = Date.now()
    resetSessionStats()
    const currentState = room.getState()
    store.beginBroadcast(new Date(), {
      sessionId: currentState.sessionId || '',
      hostName: store.publicGuhwoo().hostName || '',
      roleId: store.activeRoleId() || '',
    })
    try {
      liveStats.beginRound({
        sessionId: currentState.sessionId || '',
        hostName: store.publicGuhwoo().hostName || '',
        roleId: store.activeRoleId() || '',
      })
      for (const visitor of watchingVisitors()) liveStats.recordVisit(visitor)
    } catch { /* stats must not break live */ }
    capturePeak()
    if (shouldCaptureOverlay()) {
      overlayCapture.start({ streamKey: store.loadGuhwoo().streamKey, startedAt: broadcastStartedAt })
    }
  }
  if (event.status === 'idle' && broadcastOpen) {
    overlayCapture.stop()
    broadcastOpen = false
    store.finishBroadcast(new Date(), sessionStats())
    try { liveStats.finishRound() } catch { /* stats must not break live */ }
    resetSessionStats()
    const streamKey = store.loadGuhwoo().streamKey
    const roleId = store.activeRoleId()
    catalog.archiveFinished({ streamKey, roleId, since: broadcastStartedAt })
    broadcastStartedAt = 0
    packFinishedFlvs({ recordDir, catalog }).catch(() => {})
  }
})
let publishAudience = () => {}
let sessionStats = () => ({ viewers: 0, chats: 0 })
let resetSessionStats = () => {}
let capturePeak = () => {}
let watchingVisitors = () => []
const server = createApp({
  store,
  adminToken: process.env.ADMIN_TOKEN || '',
  allowedOrigins,
  room,
  roleTest,
  voices: (apiKey) => gateway.voices(apiKey),
  assetsDir: path.join(root, 'client', 'dist'),
  media: {
    httpPort: mediaHttpPort,
    streamName: () => store.loadGuhwoo().streamKey,
    testStreamName: () => store.loadAccount().testStreamKey,
  },
  funloomLogin,
  avatars,
  adminUsers,
  adminAccess,
  adminLockout,
  adminLoginLogs,
  adminActionLogs,
  viewerActivity,
  liveStats,
  shop,
  scheduler,
  onScheduleSaved: () => {
    relay.sync()
    publishAudience()
  },
  catalog,
  recordBurn: recordBurnEnabled(),
  avatarDir: avatarsDir,
  burnQueue,
  burnEnv,
  reports,
  mutes,
  danmakuPrefs,
  unlockLives: () => unlockLiveSessions({
    store,
    room,
    roleTest,
    closeSession: (apiKey, sessionId) => gateway.closeSession(apiKey, sessionId),
  }),
  liveStatus,
  kickViewers: (message) => kickViewers(message),
})
const moderator = createTencentModeratorFromStore(store)
const hub = attachHub(server, {
  room,
  allowedOrigins,
  viewer: (token) => funloomLogin.viewer(token),
  virtualOnline: () => store.loadSchedule().virtualOnline,
  quoteDanmaku: (token, body) => shop.quoteDanmaku(token, body),
  collectDanmaku: (token, body) => shop.collectDanmaku(token, body),
  releaseDanmaku: (token, body) => shop.releaseDanmaku(token, body),
  moderateChat: (text, dataId) => moderator.review(text, dataId),
  chatMute: (playerId) => mutes.current(playerId),
  onPublish: (event) => overlayCapture.onPublish(event),
  onSpend: (entry) => viewerActivity.recordSpend(entry),
  onWatch: (visitor) => {
    try { liveStats.recordVisit(visitor) } catch { /* stats must not break watch */ }
  },
  onDanmaku: (tier) => {
    try { liveStats.recordDanmaku(tier) } catch { /* stats must not break chat */ }
  },
})
kickAccount = hub.kickAccount
kickViewers = hub.kickAll
billing.read = (line) => hub.readDanmaku(line)
billing.ret = (line, reason) => hub.returnDanmaku(line, reason)
publishAudience = hub.publishAudience
broadcastGift = (event) => {
  overlayCapture.onGift(event)
  hub.broadcast(event)
}
addContribution = hub.addContribution
sessionStats = hub.sessionStats
resetSessionStats = hub.resetSessionStats
capturePeak = hub.capturePeak
watchingVisitors = hub.watchingVisitors
const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '0.0.0.0'
await packFinishedFlvs({ recordDir, catalog })
server.listen(port, host, () => {
  const addresses = Object.values(os.networkInterfaces()).flat().filter((entry) => entry && (entry.family === 'IPv4' || entry.family === 4) && !entry.internal)
  const urls = addresses.map((entry) => `http://${entry.address}:${port}`)
  console.log(urls.length ? `局域网可访问 ${urls.join('、')}` : `listening on ${host}:${port}`)
  console.log(`管理后台 http://127.0.0.1:${port}${adminAccess.path()}`)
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
  if (roleTest.getState().status !== 'idle') await roleTest.stop().catch(() => {})
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
