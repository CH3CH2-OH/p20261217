import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { activeOverride, currentPlan, formatNextStart, isInsideSchedule, nextBroadcastStart, overrideConflicts, parseDateTime } from './broadcastSchedule.js'
import { isAllowedOrigin } from './origins.js'
import { recordBurnAllowed, recordBurnEnabled } from './recordBurn.js'
import { collectRecordPack, replaceBurnedMp4 } from './recordPack.js'
import { avatarFileForAdmin, buildRecordExportZip, describeRecordExport, overlayFileForAdmin } from './recordExport.js'
import { readZip } from './recordZip.js'
import { overlayPathFor, readOverlayTimeline } from './liveOverlayLog.js'
import { packFinishedFlvs } from './recordMp4.js'
import { createAdminSessions } from './adminSessions.js'
import { loginIp } from './adminLoginLogs.js'
import { describeAdminAction, isAdminMutation } from './adminActionLogs.js'

function proxyFlv(req, res, httpPort, streamName) {
  const upstream = http.request({
    hostname: '127.0.0.1',
    port: httpPort,
    path: `/live/${streamName}.flv`,
    method: 'GET',
  }, (up) => {
    res.writeHead(up.statusCode || 502, { 'content-type': 'video/x-flv', 'cache-control': 'no-cache' })
    up.pipe(res)
  })
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  req.on('close', () => upstream.destroy())
  upstream.end()
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function bearer(req) {
  const value = String(req.headers.authorization || '')
  return value.startsWith('Bearer ') ? value.slice(7) : ''
}

function applyCors(req, res, allowedOrigins) {
  const origin = req.headers.origin
  if (origin && isAllowedOrigin(origin, allowedOrigins)) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'Origin')
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS')
    res.setHeader('access-control-allow-headers', 'authorization,content-type,x-chat-token')
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('invalid json'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function readRaw(req, limit, tooLarge = '视频需小于 200MB') {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error(tooLarge), { status: 400 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function libraryRoles(store) {
  return (store.listRoles().roles || []).map((role) => ({ id: role.id, name: role.name || role.hostName || '未命名' }))
}

function presentAdminRole(detail) {
  const faces = (detail.faces || []).map((face) => ({
    ...face,
    image: typeof face.image === 'string' && face.image.startsWith('data:image/')
      ? `/api/admin/roles/${detail.id}/faces/${face.id}`
      : (face.image || ''),
  }))
  const opening = faces.find((face) => face.opening === true) || faces[0]
  const image = typeof detail.image === 'string' && detail.image.startsWith('data:image/') && opening?.id
    ? `/api/admin/roles/${detail.id}/faces/${opening.id}`
    : (detail.image || '')
  return { ...detail, image, faces }
}

function decodeFaceImage(value) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+=*)$/i.exec(value)
  if (!match) return null
  return { type: match[1], bytes: Buffer.from(match[2], 'base64') }
}

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

function clock(store) {
  return typeof store.now === 'function' ? store.now() : new Date()
}

function liveHostName(store) {
  return store.publicGuhwoo().hostName || ''
}

function presentLive(store, room, catalog, now = clock(store)) {
  const schedule = store.loadSchedule()
  const aspect = store.publicGuhwoo().aspectRatio
  const next = nextBroadcastStart(schedule, now)
  return {
    ...room.getState(),
    aspectRatio: aspect === '16:9' ? '16:9' : '9:16',
    nextStart: formatNextStart(next, schedule.timezone),
    replayUrl: schedule.replayUrl || null,
    exitUrl: schedule.exitUrl || null,
    replays: catalog?.publicReplays?.(store.activeRoleId?.() || '') || [],
    records: store.broadcastRecords(),
    hostName: liveHostName(store),
  }
}

function roleNames(store) {
  return Object.fromEntries((store.listRoles().roles || []).map((role) => [role.id, role.name || role.hostName || '未命名']))
}

async function startTempSource(store, room, override) {
  const status = room.getState().status
  if (status !== 'idle') await room.stop()
  if (override.source === 'tools') throw Object.assign(new Error('开播时间不正确'), { status: 400 })
  if (!store.activateRole(override.roleId)) throw Object.assign(new Error('请选择已发布角色'), { status: 400 })
  return room.start(store.loadOfficialGuhwoo())
}

function recordingType(file) {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.mp4') return 'video/mp4'
  if (ext === '.webm') return 'video/webm'
  if (ext === '.mov') return 'video/quicktime'
  return 'video/x-flv'
}

function sendRecording(req, res, file) {
  const stat = fs.statSync(file)
  const total = stat.size
  const common = { 'content-type': recordingType(file), 'accept-ranges': 'bytes', 'cache-control': 'no-cache' }
  const range = typeof req.headers.range === 'string' ? req.headers.range : ''
  const match = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (match) {
    const start = match[1] === '' ? 0 : Number(match[1])
    const end = match[2] === '' ? total - 1 : Number(match[2])
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= total) {
      res.writeHead(416, { 'content-range': `bytes */${total}` })
      res.end()
      return
    }
    const last = Math.min(end, total - 1)
    res.writeHead(206, {
      ...common,
      'content-length': last - start + 1,
      'content-range': `bytes ${start}-${last}/${total}`,
    })
    fs.createReadStream(file, { start, end: last }).pipe(res)
    return
  }
  res.writeHead(200, { ...common, 'content-length': total })
  fs.createReadStream(file).pipe(res)
}

function presentSchedule(store, scheduler) {
  const saved = store.loadSchedule()
  const now = new Date()
  const plan = currentPlan(saved, now)
  return {
    ...saved,
    active: saved.plans?.length ? plan != null : saved.enabled && isInsideSchedule(saved, now),
    currentPlan: plan,
    nextStart: formatNextStart(nextBroadcastStart(saved, now), saved.timezone),
    lastError: scheduler?.lastError?.() || null,
    recordBurn: saved.recordBurn === true,
    recordBurnAllowed: recordBurnAllowed({ schedule: saved }),
    recordBurnLocked: !recordBurnEnabled(),
  }
}

export function createApp({ store, adminToken, allowedOrigins, room, roleTest = null, voices, assetsDir = null, media = null, funloomLogin = null, scheduler = null, onScheduleSaved = null, catalog = null, shop = null, reports = null, mutes = null, danmakuPrefs = null, unlockLives = null, liveStatus = null, avatars = null, adminUsers = null, adminLoginLogs = null, adminActionLogs = null, viewerActivity = null, recordBurn = recordBurnEnabled(), avatarDir = '', burnQueue = null, burnEnv = null, kickViewers = () => {}, adminAccess = null, adminLockout = null, liveStats = null }) {
  const sessions = adminUsers ? createAdminSessions({ users: adminUsers }) : null
  function currentAdmin(req) {
    return sessions?.userFor(bearer(req)) || ''
  }
  function requireAdmin(req, res) {
    if (!sessions) return 'admin'
    const user = currentAdmin(req)
    if (user) return user
    send(res, 401, { error: '请先登录' })
    return ''
  }
  let roleTestLock = Promise.resolve()
  function withRoleTestLock(task) {
    const run = roleTestLock.then(task, task)
    roleTestLock = run.then(() => {}, () => {})
    return run
  }
  let roleTestSeen = Date.now()
  let roleTestWatching = 0
  function touchRoleTest() {
    roleTestSeen = Date.now()
  }
  if (roleTest) {
    const watch = setInterval(() => {
      const status = roleTest.getState().status
      if (status === 'idle' || roleTestWatching > 0) return
      if (Date.now() - roleTestSeen < 5000) return
      roleTest.stop().catch(() => {})
    }, 500)
    watch.unref?.()
  }
  return http.createServer(async (req, res) => {
    applyCors(req, res, allowedOrigins)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    const url = new URL(req.url, 'http://localhost')
    try {
      const clientIp = loginIp(req)
      const adminPage = url.pathname === '/admin' || url.pathname === '/admin.html' || (adminAccess && url.pathname === adminAccess.path())
      if (adminAccess && (adminPage || url.pathname.startsWith('/api/admin/'))) {
        if (!adminAccess.allowed(clientIp)) return send(res, 404, { error: 'not found' })
      }
      if (adminAccess && (url.pathname === '/admin' || url.pathname === '/admin.html')) {
        return send(res, 404, { error: 'not found' })
      }
      if (adminActionLogs && isAdminMutation(req.method, url.pathname)) {
        const actor = currentAdmin(req)
        if (actor) {
          res.on('finish', () => {
            if (res.statusCode < 200 || res.statusCode >= 400) return
            const described = describeAdminAction(req.method, url.pathname)
            adminActionLogs.record({
              username: actor,
              action: described.action,
              detail: described.detail,
              ip: clientIp,
            })
          })
        }
      }
      if (adminUsers && req.method === 'POST' && url.pathname === '/api/admin/login') {
        const body = await readBody(req)
        const username = String(body.username || '').trim()
        const ip = loginIp(req)
        if (adminLockout?.locked(ip)) {
          adminLoginLogs?.record({ username, ok: false, ip })
          return send(res, 403, { error: '登录失败次数过多，请稍后再试' })
        }
        const token = sessions.login(body.username, body.password)
        adminLoginLogs?.record({ username, ok: Boolean(token), ip })
        if (!token) {
          adminLockout?.fail(ip)
          return send(res, 401, { error: '账户或密码不正确' })
        }
        adminLockout?.succeed(ip)
        return send(res, 200, { token, username })
      }
      if (adminAccess && req.method === 'GET' && url.pathname === '/api/admin/access') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, adminAccess.snapshot(loginIp(req), adminLockout?.lockedIps() || []))
      }
      if (adminAccess && req.method === 'PUT' && url.pathname === '/api/admin/access') {
        if (!requireAdmin(req, res)) return
        const body = await readBody(req)
        adminAccess.saveAllowIps(body.allowIps, loginIp(req))
        return send(res, 200, adminAccess.snapshot(loginIp(req), adminLockout?.lockedIps() || []))
      }
      if (adminAccess && req.method === 'POST' && url.pathname === '/api/admin/access/unlock') {
        if (!requireAdmin(req, res)) return
        const body = await readBody(req)
        adminLockout?.unlock(body.ip)
        return send(res, 200, adminAccess.snapshot(loginIp(req), adminLockout?.lockedIps() || []))
      }
      if (adminLoginLogs && req.method === 'GET' && url.pathname === '/api/admin/login-logs') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, { logs: adminLoginLogs.list() })
      }
      if (adminActionLogs && req.method === 'GET' && url.pathname === '/api/admin/action-logs') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, { logs: adminActionLogs.list() })
      }
      if (viewerActivity && req.method === 'GET' && url.pathname === '/api/admin/viewers') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, viewerActivity.list())
      }
      if (viewerActivity && req.method === 'GET' && url.pathname.startsWith('/api/admin/viewers/')) {
        if (!requireAdmin(req, res)) return
        let id = url.pathname.slice('/api/admin/viewers/'.length)
        try { id = decodeURIComponent(id) } catch { /* keep the raw path id */ }
        const user = viewerActivity.get(id)
        if (!user) return send(res, 404, { error: '没有这个用户' })
        let balance = null
        if (shop && typeof shop.balanceFor === 'function') {
          try { balance = await shop.balanceFor(user.id) } catch { balance = null }
        }
        return send(res, 200, { user, balance })
      }
      if (liveStats && req.method === 'GET' && url.pathname === '/api/admin/stats') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, liveStats.query({
          from: url.searchParams.get('from') || '',
          to: url.searchParams.get('to') || '',
        }))
      }
      if (adminUsers && req.method === 'POST' && url.pathname === '/api/admin/logout') {
        sessions.logout(bearer(req))
        return send(res, 200, { ok: true })
      }
      if (adminUsers && url.pathname === '/api/admin/users' && req.method === 'GET') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, { users: adminUsers.list() })
      }
      if (adminUsers && url.pathname === '/api/admin/users' && req.method === 'POST') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, { users: adminUsers.add(await readBody(req)) })
      }
      const userPrefix = '/api/admin/users/'
      if (adminUsers && url.pathname.startsWith(userPrefix) && req.method === 'PUT') {
        if (!requireAdmin(req, res)) return
        const username = decodeURIComponent(url.pathname.slice(userPrefix.length))
        const body = await readBody(req)
        adminUsers.setPassword(username, body.password)
        sessions.dropUser(username)
        return send(res, 200, { users: adminUsers.list() })
      }
      if (adminUsers && url.pathname.startsWith(userPrefix) && req.method === 'DELETE') {
        if (!requireAdmin(req, res)) return
        const username = decodeURIComponent(url.pathname.slice(userPrefix.length))
        adminUsers.remove(username)
        sessions.dropUser(username)
        return send(res, 200, { users: adminUsers.list() })
      }
      const adminLive = (req.method === 'POST' && url.pathname === '/api/live')
        || (req.method === 'DELETE' && url.pathname === '/api/live')
        || (req.method === 'POST' && url.pathname === '/api/live/control')
      if (sessions && (url.pathname.startsWith('/api/admin/') || adminLive)) {
        if (!requireAdmin(req, res)) return
      }
      const recordingPrefix = '/media/recordings/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingPrefix)) {
        const id = decodeURIComponent(url.pathname.slice(recordingPrefix.length))
        const file = catalog?.fileForPublic(id, store.activeRoleId?.() || '')
        if (!file) return send(res, 404, { error: 'not found' })
        sendRecording(req, res, file)
        return
      }
      const avatarPrefix = '/media/avatars/'
      if (avatars && req.method === 'GET' && url.pathname.startsWith(avatarPrefix)) {
        const file = avatars.fileForPublic(decodeURIComponent(url.pathname.slice(avatarPrefix.length)))
        if (!file) return send(res, 404, { error: 'not found' })
        const ext = path.extname(file).toLowerCase()
        const type = ext === '.jpg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/png'
        res.writeHead(200, { 'content-type': type, 'cache-control': 'public, max-age=3600' })
        fs.createReadStream(file).pipe(res)
        return
      }
      if (req.method === 'GET' && url.pathname === '/media/live.flv') {
        const streamName = media?.streamName?.()
        if (!media || !streamName) return send(res, 404, { error: 'not found' })
        proxyFlv(req, res, media.httpPort, streamName)
        return
      }
      if (req.method === 'GET' && url.pathname === '/media/role-test.flv') {
        const streamName = media?.testStreamName?.()
        if (!media || !streamName) return send(res, 404, { error: 'not found' })
        proxyFlv(req, res, media.httpPort, streamName)
        return
      }
      if (roleTest && req.method === 'GET' && url.pathname === '/api/admin/role-test') {
        touchRoleTest()
        const state = roleTest.getState()
        return send(res, 200, { ...state, hostName: roleTest.hostName?.() || roleTest.currentHost || '', roleId: roleTest.currentRoleId || '' })
      }
      if (roleTest && req.method === 'POST' && url.pathname === '/api/admin/role-test') {
        const body = await readBody(req)
        roleTestWatching += 1
        touchRoleTest()
        try {
          const started = await withRoleTestLock(async () => {
            const account = store.loadAccount()
            if (account.apiKey && account.apiKey === account.testApiKey && room.getState().status !== 'idle') {
              throw Object.assign(new Error('正式直播正在使用同一把 Guhwoo key，当前套餐只允许 1 路会话。请先停正式直播，或在基础里保存另一把测试 key'), { status: 409 })
            }
            const stopCurrent = async () => {
              if (roleTest.getState().status === 'idle') return
              await roleTest.stop().catch((error) => { if (error.status !== 409) throw error })
            }
            await stopCurrent()
            const config = store.roleTestConfig(body.roleId)
            roleTest.currentHost = config.hostName || ''
            roleTest.currentRoleId = body.roleId || ''
            roleTest.faceRules = config.faceRules || null
            const view = (state) => ({ ...state, hostName: roleTest.hostName?.() || config.hostName || '', roleId: roleTest.currentRoleId || '' })
            for (let attempt = 0; attempt < 4; attempt += 1) {
              try {
                return view(await roleTest.start(config))
              } catch (error) {
                if (error.status !== 429 || attempt === 3) {
                  if (roleTest.getState().status === 'idle') roleTest.currentRoleId = ''
                  throw error
                }
                await stopCurrent()
                await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
              }
            }
          })
          touchRoleTest()
          return send(res, 200, started)
        } finally {
          roleTestWatching = Math.max(0, roleTestWatching - 1)
          touchRoleTest()
        }
      }
      if (roleTest && req.method === 'DELETE' && url.pathname === '/api/admin/role-test') {
        touchRoleTest()
        const stopped = await roleTest.stop()
        roleTest.currentRoleId = ''
        return send(res, 200, stopped)
      }
      if (roleTest && req.method === 'POST' && url.pathname === '/api/admin/role-test/chat') {
        touchRoleTest()
        const body = await readBody(req)
        await roleTest.chat(
          { playerId: 'role-test', nickname: '测试', avatarUrl: '' },
          String(body.text || ''),
          body.tier,
          Number(body.seconds),
          Number(body.price),
          '',
        )
        return send(res, 200, { ok: true })
      }
      if (req.method === 'GET' && url.pathname === '/api/funloom') return send(res, 200, store.publicFunloom())
      if (funloomLogin && req.method === 'GET' && url.pathname === '/api/funloom/login') return send(res, 200, funloomLogin.config())
      if (funloomLogin && req.method === 'GET' && url.pathname === '/api/funloom/me') {
        const token = req.headers['x-chat-token']
        const player = funloomLogin.viewer(typeof token === 'string' ? token : '')
        if (!player) return send(res, 401, { error: '请先登录' })
        return send(res, 200, { id: player.id, nickname: player.nickname, avatarUrl: player.avatarUrl })
      }
      if (funloomLogin && req.method === 'POST' && url.pathname === '/api/funloom/login') {
        return send(res, 200, await funloomLogin.exchange(await readBody(req)))
      }
      function chatToken(req) {
        const value = req.headers['x-chat-token']
        return typeof value === 'string' ? value : ''
      }
      if (shop && req.method === 'GET' && url.pathname === '/api/admin/products') return send(res, 200, await shop.adminList())
      if (shop && req.method === 'PUT' && url.pathname === '/api/admin/products') {
        return send(res, 200, await shop.save(await readBody(req)))
      }
      if (shop && req.method === 'POST' && url.pathname === '/api/admin/products/refresh') return send(res, 200, await shop.refresh())
      if (shop && req.method === 'GET' && url.pathname === '/api/products') return send(res, 200, await shop.publicList())
      if (shop && req.method === 'GET' && url.pathname === '/api/funloom/wallet') return send(res, 200, await shop.wallet(chatToken(req)))
      if (shop && req.method === 'POST' && url.pathname === '/api/funloom/recharge') {
        return send(res, 200, await shop.recharge(chatToken(req), req.headers.origin || ''))
      }
      if (shop && req.method === 'POST' && url.pathname === '/api/gifts') {
        return send(res, 200, await shop.gift(chatToken(req), await readBody(req)))
      }
      if (reports && req.method === 'POST' && url.pathname === '/api/reports') {
        const player = funloomLogin?.viewer(chatToken(req))
        if (!player) return send(res, 401, { error: '请先登录' })
        const body = await readBody(req)
        const messageId = String(body.messageId || '').trim()
        const message = (room.getState().chats || []).find((item) => item.id === messageId)
        if (!message) return send(res, 404, { error: '这条弹幕已经不在了' })
        if (message.from === 'character' || !message.playerId) return send(res, 400, { error: '主播发言不能举报' })
        return send(res, 200, reports.submit({ reporter: player, message, reason: body.reason, hostName: liveHostName(store) }))
      }
      if (mutes && req.method === 'GET' && url.pathname === '/api/mute') {
        const player = funloomLogin?.viewer(chatToken(req))
        if (!player) return send(res, 401, { error: '请先登录' })
        return send(res, 200, mutes.current(player.id))
      }
      if (danmakuPrefs && req.method === 'GET' && url.pathname === '/api/danmaku-default') {
        const player = funloomLogin?.viewer(chatToken(req))
        if (!player) return send(res, 401, { error: '请先登录' })
        return send(res, 200, danmakuPrefs.current(player.id))
      }
      if (danmakuPrefs && req.method === 'PUT' && url.pathname === '/api/danmaku-default') {
        const player = funloomLogin?.viewer(chatToken(req))
        if (!player) return send(res, 401, { error: '请先登录' })
        const body = await readBody(req)
        return send(res, 200, danmakuPrefs.save(player.id, body.itemId))
      }
      function presentReports() {
        return reports.adminList().map((item) => ({
          ...item,
          hostName: item.hostName || liveHostName(store),
          playerId: item.playerId || funloomLogin?.playerByNickname?.(item.nickname)?.id || '',
        }))
      }
      if (reports && req.method === 'GET' && url.pathname === '/api/admin/reports') {
        return send(res, 200, { reports: presentReports() })
      }
      if (mutes && req.method === 'GET' && url.pathname === '/api/admin/mutes') {
        return send(res, 200, { mutes: mutes.list() })
      }
      const muteItem = url.pathname.match(/^\/api\/admin\/mutes\/([^/]+)$/)
      if (mutes && req.method === 'DELETE' && muteItem) {
        mutes.unmute(decodeURIComponent(muteItem[1]))
        return send(res, 200, { mutes: mutes.list() })
      }
      const reportMute = url.pathname.match(/^\/api\/admin\/reports\/([^/]+)\/mute$/)
      if (reports && mutes && req.method === 'POST' && reportMute) {
        const report = reports.get(decodeURIComponent(reportMute[1]))
        if (!report) return send(res, 404, { error: '这条举报已经不在了' })
        const body = await readBody(req)
        const target = body.target === 'reporter' ? 'reporter' : body.target === 'reported' ? 'reported' : ''
        if (!target) return send(res, 400, { error: '请选择限制举报者或被举报者' })
        const nickname = target === 'reporter' ? report.reporterName : report.nickname
        const playerId = target === 'reporter'
          ? report.reporterId
          : (report.playerId || funloomLogin?.playerByNickname?.(report.nickname)?.id || '')
        const muted = mutes.mute({ playerId, nickname, minutes: body.minutes, reportId: report.id })
        const handled = reports.markHandled(report.id, { target, minutes: Number(body.minutes), nickname })
        return send(res, 200, { report: handled, mute: muted, reports: presentReports() })
      }
      if (req.method === 'GET' && url.pathname === '/api/guhwoo') return send(res, 200, store.publicGuhwoo())
      if (req.method === 'GET' && url.pathname === '/api/live') return send(res, 200, presentLive(store, room, catalog))
      if (req.method === 'POST' && url.pathname === '/api/live') {
        return send(res, 200, await room.start(store.loadGuhwoo()))
      }
      if (req.method === 'POST' && url.pathname === '/api/live/control') {
        return send(res, 200, room.control(await readBody(req)))
      }
      if (req.method === 'DELETE' && url.pathname === '/api/live') {
        const schedule = store.loadSchedule()
        if (activeOverride(schedule, clock(store))) store.saveSchedule({ ...schedule, pauseCurrent: true })
        return send(res, 200, await room.stop())
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/temp-live/preview') {
        const body = await readBody(req)
        const schedule = store.loadSchedule()
        if (!parseDateTime(body.startAt) || !parseDateTime(body.endAt)) throw new Error('开播时间不正确')
        return send(res, 200, { conflicts: overrideConflicts(schedule.plans, body.startAt, body.endAt, schedule.timezone, roleNames(store)) })
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/temp-live') {
        const saved = store.saveTempLive(await readBody(req))
        const override = activeOverride(saved, clock(store))
        if (override && override.stopped !== true) await startTempSource(store, room, override)
        return send(res, 200, presentLive(store, room, catalog))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/live') {
        const source = 'role'
        const state = await room.adminState()
        const records = store.broadcastRecords()
        const current = store.openBroadcastState()
        const snapshot = source === 'role' ? liveStatus?.read?.() : null
        if (snapshot && (state.status === 'starting' || state.status === 'live')) {
          return send(res, 200, {
            ...state,
            status: snapshot.status,
            hostName: snapshot.hostName,
            stage: snapshot.stage,
            stages: snapshot.stages,
            source,
            records,
            current,
          })
        }
        return send(res, 200, { ...state, source, records, current })
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/funloom') return send(res, 200, store.adminFunloom())
      if (req.method === 'PUT' && url.pathname === '/api/admin/funloom') {
        const saved = store.saveFunloom(await readBody(req), {
          beforeSwitch() {
            funloomLogin?.clearViewers?.()
            shop?.dropPendingHolds?.()
          },
        })
        if (saved.switched) {
          kickViewers('登录配置已切换，请重新登录')
          try {
            if (shop?.refresh) await shop.refresh()
          } catch {
            return send(res, 200, { ...saved, refreshError: '道具刷新失败' })
          }
        }
        return send(res, 200, saved)
      }
      function burnOpen() {
        return recordBurn !== false && recordBurnAllowed({ schedule: store.loadSchedule() })
      }
      function requireBurn(res) {
        if (!burnQueue) {
          send(res, 404, { error: 'not found' })
          return false
        }
        if (!burnOpen()) {
          send(res, 403, { error: '烧录未开启' })
          return false
        }
        return true
      }
      if (url.pathname === '/api/admin/burn' || url.pathname.startsWith('/api/admin/burn/')) {
        if (!requireBurn(res)) return
        if (req.method === 'GET' && url.pathname === '/api/admin/burn/env') {
          if (!burnEnv) return send(res, 404, { error: 'not found' })
          if (typeof burnEnv.refreshReady === 'function') await burnEnv.refreshReady()
          return send(res, 200, burnEnv.snapshot())
        }
        if (req.method === 'POST' && url.pathname === '/api/admin/burn/env/setup') {
          if (!burnEnv) return send(res, 404, { error: 'not found' })
          burnEnv.start().catch(() => {})
          return send(res, 200, burnEnv.snapshot())
        }
        if (req.method === 'GET' && url.pathname === '/api/admin/burn') return send(res, 200, burnQueue.snapshot())
        if (req.method === 'POST' && url.pathname === '/api/admin/burn/start') {
          const body = await readBody(req)
          burnQueue.start(body.id).catch(() => {})
          return send(res, 200, burnQueue.snapshot())
        }
        if (req.method === 'POST' && url.pathname === '/api/admin/burn/pause') {
          const body = await readBody(req)
          burnQueue.pause(body.id)
          return send(res, 200, burnQueue.snapshot())
        }
        if (req.method === 'POST' && url.pathname === '/api/admin/burn/resume') {
          const body = await readBody(req)
          burnQueue.start(body.id).catch(() => {})
          return send(res, 200, burnQueue.snapshot())
        }
        if (req.method === 'POST' && url.pathname === '/api/admin/burn/import') {
          if (!catalog) return send(res, 404, { error: 'not found' })
          const rawName = typeof req.headers['x-filename'] === 'string' ? req.headers['x-filename'] : ''
          const rawId = typeof req.headers['x-recording-id'] === 'string' ? req.headers['x-recording-id'] : ''
          const kind = typeof req.headers['x-kind'] === 'string' ? req.headers['x-kind'] : ''
          let filename = rawName
          let recordingId = rawId
          try { filename = decodeURIComponent(rawName) } catch { filename = rawName }
          try { recordingId = decodeURIComponent(rawId) } catch { recordingId = rawId }
          const bytes = await readRaw(req, 512 * 1024 * 1024, '视频需小于 512MB')
          const stem = path.basename(recordingId || filename).replace(/\.[^.]+$/, '').replace(/\.overlay$/, '')
          if (kind === 'avatar') {
            const name = path.basename(filename)
            if (!name || name.includes('..')) return send(res, 400, { error: '头像文件不正确' })
            fs.mkdirSync(avatarDir, { recursive: true })
            fs.writeFileSync(path.join(avatarDir, name), bytes)
            return send(res, 200, { ok: true, name })
          }
          const listed = catalog.list()
          const matched = listed.find((item) => path.basename(item.id).replace(/\.[^.]+$/, '') === stem)
          if (kind === 'overlay') {
            if (!matched) return send(res, 400, { error: `缺少 ${stem} 的视频`, missing: filename || `${stem}.overlay.json` })
            const full = catalog.fileForAdmin(matched.id)
            fs.writeFileSync(overlayPathFor(full), bytes)
            return send(res, 200, { ok: true, id: matched.id })
          }
          if (kind === 'zip') {
            const packed = readZip(bytes)
            const videos = packed.filter((file) => /\.(flv|mp4|webm|mov)$/i.test(file.name))
            if (!videos.length) return send(res, 400, { error: '压缩包里没有视频' })
            for (const file of packed.filter((item) => item.name.toLowerCase().endsWith('.overlay.json'))) {
              const stem = path.basename(file.name).replace(/\.overlay\.json$/i, '')
              if (!videos.some((video) => path.basename(video.name).replace(/\.[^.]+$/, '') === stem)) {
                return send(res, 400, { error: `缺少 ${stem} 的视频`, missing: path.basename(file.name) })
              }
            }
            let imported = ''
            for (const video of videos) {
              const filename = path.basename(video.name)
              const ext = path.extname(filename).toLowerCase() || '.flv'
              const stem = filename.replace(/\.[^.]+$/, '')
              const listedNow = catalog.list()
              const matchedVideo = listedNow.find((item) => path.basename(item.id).replace(/\.[^.]+$/, '') === stem)
              const videoId = matchedVideo?.id || `live/import/${stem}${ext}`
              catalog.importClip({ id: videoId, bytes: video.bytes })
              imported = videoId
            }
            for (const file of packed) {
              const filename = path.basename(file.name)
              if (/\.(flv|mp4|webm|mov)$/i.test(filename)) continue
              if (filename.toLowerCase().endsWith('.overlay.json')) {
                const stem = filename.replace(/\.overlay\.json$/i, '')
                const matchedVideo = catalog.list().find((item) => path.basename(item.id).replace(/\.[^.]+$/, '') === stem)
                if (!matchedVideo) return send(res, 400, { error: `缺少 ${stem} 的视频`, missing: filename })
                fs.writeFileSync(overlayPathFor(catalog.fileForAdmin(matchedVideo.id)), file.bytes)
                continue
              }
              if (!filename || filename.includes('..')) return send(res, 400, { error: '头像文件不正确' })
              fs.mkdirSync(avatarDir, { recursive: true })
              fs.writeFileSync(path.join(avatarDir, filename), file.bytes)
            }
            await packFinishedFlvs({ recordDir: catalog.rootDir(), catalog })
            const packedId = catalog.list().find((item) => path.basename(item.id).replace(/\.[^.]+$/, '') === path.basename(imported).replace(/\.[^.]+$/, ''))?.id || imported
            const packedFull = catalog.fileForAdmin(packedId)
            const timeline = packedFull ? readOverlayTimeline(packedFull) : null
            return send(res, 200, { ok: true, id: packedId, overlay: Boolean(timeline), events: timeline ? timeline.events.length : 0 })
          }
          if (kind !== 'video') return send(res, 400, { error: '导入类型不正确' })
          const ext = path.extname(filename || recordingId).toLowerCase() || '.flv'
          const id = recordingId.includes('/') ? recordingId : (matched?.id || `live/import/${stem}${ext}`)
          catalog.importClip({ id, bytes })
          await packFinishedFlvs({ recordDir: catalog.rootDir(), catalog })
          const packedId = catalog.fileForAdmin(id.replace(/\.[^.]+$/, '.mp4')) ? id.replace(/\.[^.]+$/, '.mp4') : id
          return send(res, 200, { ok: true, id: packedId })
        }
        return send(res, 404, { error: 'not found' })
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/recordings') {
        return send(res, 200, catalog?.library(libraryRoles(store)) || { groups: [] })
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/recordings/pending') {
        if (!catalog) return send(res, 404, { error: 'not found' })
        const recordings = catalog.pendingBurns().map((item) => {
          const full = catalog.fileForAdmin(item.id)
          const timeline = full ? readOverlayTimeline(full) : null
          const avatarsUsed = []
          for (const event of timeline?.events || []) {
            const name = String(event.avatarUrl || '').replace(/^\/media\/avatars\//, '')
            if (name && !name.includes('..') && !name.includes('/') && !name.includes('\\') && !avatarsUsed.includes(name)) {
              avatarsUsed.push(name)
            }
          }
          return {
            id: item.id,
            overlay: Boolean(full && fs.existsSync(overlayPathFor(full))),
            avatars: avatarsUsed,
          }
        })
        return send(res, 200, { recordings })
      }
      const recordingPack = '/api/admin/recordings/pack/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingPack)) {
        if (!catalog) return send(res, 404, { error: 'not found' })
        const id = decodeURIComponent(url.pathname.slice(recordingPack.length))
        const pack = collectRecordPack({ recordDir: catalog.recordDir || '', catalog, avatarDir, id })
        if (pack.missing.length) return send(res, 409, { error: '导出文件不完整', missing: pack.missing })
        return send(res, 200, {
          id,
          files: pack.files.map((file) => ({ name: file.name, data: fs.readFileSync(file.path).toString('base64') })),
        })
      }
      const recordingBurned = '/api/admin/recordings/burned/'
      if (req.method === 'POST' && url.pathname.startsWith(recordingBurned)) {
        if (!catalog) return send(res, 404, { error: 'not found' })
        const id = decodeURIComponent(url.pathname.slice(recordingBurned.length))
        try {
          const bytes = await readRaw(req, 512 * 1024 * 1024, '视频需小于 512MB')
          const next = replaceBurnedMp4({ recordDir: catalog.recordDir || '', catalog, id, bytes })
          return send(res, 200, { id: next })
        } catch (error) {
          return send(res, error.status || 500, { error: error.message || '替换烧录回放失败' })
        }
      }
      const recordingExportZip = '/api/admin/recordings/export-zip/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingExportZip)) {
        if (!catalog) return send(res, 404, { error: 'not found' })
        const id = decodeURIComponent(url.pathname.slice(recordingExportZip.length))
        if (!catalog.fileForAdmin(id)) return send(res, 404, { error: '没有这个录像' })
        const packed = buildRecordExportZip({ catalog, avatarDir, id })
        res.writeHead(200, {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="${packed.name}"`,
          'content-length': packed.bytes.length,
          'cache-control': 'no-cache',
        })
        res.end(packed.bytes)
        return
      }
      const recordingExport = '/api/admin/recordings/export/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingExport)) {
        if (!catalog) return send(res, 404, { error: 'not found' })
        const id = decodeURIComponent(url.pathname.slice(recordingExport.length))
        if (!catalog.fileForAdmin(id)) return send(res, 404, { error: '没有这个录像' })
        const info = describeRecordExport({ catalog, avatarDir, id })
        const folder = path.basename(id).replace(/\.[^.]+$/, '')
        return send(res, 200, {
          ...info,
          folder,
          zipName: `${folder}.zip`,
          zipUrl: `/api/admin/recordings/export-zip/${encodeURIComponent(id)}`,
        })
      }
      const recordingOverlay = '/api/admin/recordings/overlay/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingOverlay)) {
        const id = decodeURIComponent(url.pathname.slice(recordingOverlay.length))
        const file = overlayFileForAdmin(catalog, id)
        if (!file) return send(res, 404, { error: 'not found' })
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': `attachment; filename="${path.basename(file)}"`,
          'cache-control': 'no-cache',
        })
        fs.createReadStream(file).pipe(res)
        return
      }
      const recordingAvatar = '/api/admin/recordings/avatar/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingAvatar)) {
        const name = decodeURIComponent(url.pathname.slice(recordingAvatar.length))
        const file = avatarFileForAdmin(avatarDir, name)
        if (!file) return send(res, 404, { error: 'not found' })
        const ext = path.extname(file).toLowerCase()
        const type = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/png'
        res.writeHead(200, {
          'content-type': type,
          'content-disposition': `attachment; filename="${path.basename(file)}"`,
          'cache-control': 'no-cache',
        })
        fs.createReadStream(file).pipe(res)
        return
      }
      const recordingFile = '/api/admin/recordings/file/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingFile)) {
        const id = decodeURIComponent(url.pathname.slice(recordingFile.length))
        const file = catalog?.fileForAdmin(id)
        if (!file) return send(res, 404, { error: 'not found' })
        sendRecording(req, res, file)
        return
      }
      const recordingAdmin = '/api/admin/recordings/'
      if (url.pathname.startsWith(recordingAdmin)) {
        const id = decodeURIComponent(url.pathname.slice(recordingAdmin.length))
        if (!catalog) return send(res, 404, { error: 'not found' })
        if (req.method === 'PUT') {
          const body = await readBody(req)
          const hasShown = Object.prototype.hasOwnProperty.call(body, 'shown')
          const hasTitle = Object.prototype.hasOwnProperty.call(body, 'title')
          if (!hasShown && !hasTitle) return send(res, 400, { error: '显示设置不正确' })
          if (hasShown && typeof body.shown !== 'boolean') return send(res, 400, { error: '显示设置不正确' })
          if (hasTitle && typeof body.title !== 'string') return send(res, 400, { error: '标题不正确' })
          if (hasShown) catalog.setShown(id, body.shown)
          if (hasTitle) catalog.setTitle(id, body.title)
          return send(res, 200, catalog.library(libraryRoles(store)))
        }
        if (req.method === 'DELETE') {
          burnQueue?.drop?.(id)
          try {
            catalog.remove(id)
          } catch (error) {
            if (error.status !== 409) throw error
            await new Promise((resolve) => setTimeout(resolve, 80))
            catalog.remove(id)
          }
          return send(res, 200, catalog.library(libraryRoles(store)))
        }
      }
      const roleFace = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)\/faces\/([^/]+)$/)
      if (req.method === 'GET' && roleFace) {
        const image = store.faceImage(decodeURIComponent(roleFace[1]), decodeURIComponent(roleFace[2]))
        if (typeof image === 'string' && image.startsWith('https://')) {
          res.writeHead(302, { location: image, 'cache-control': 'no-cache' })
          res.end()
          return
        }
        const decoded = decodeFaceImage(image)
        if (!decoded) return send(res, 404, { error: 'not found' })
        res.writeHead(200, { 'content-type': decoded.type, 'cache-control': 'no-cache' })
        res.end(decoded.bytes)
        return
      }
      const roleRecordings = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)\/recordings$/)
      if (roleRecordings) {
        const roleId = decodeURIComponent(roleRecordings[1])
        if (!catalog) return send(res, 404, { error: 'not found' })
        if (req.method === 'GET') return send(res, 200, { recordings: catalog.listRole(roleId) })
        if (req.method === 'POST') {
          const rawName = typeof req.headers['x-filename'] === 'string' ? req.headers['x-filename'] : ''
          let filename = rawName
          try { filename = decodeURIComponent(rawName) } catch { filename = rawName }
          const bytes = await readRaw(req, 512 * 1024 * 1024, '视频需小于 512MB')
          catalog.upload(roleId, { filename, bytes })
          await packFinishedFlvs({ recordDir: catalog.rootDir(), catalog })
          return send(res, 200, { recordings: catalog.listRole(roleId) })
        }
      }
      if (req.method === 'POST' && url.pathname === '/api/admin/live-sessions/unlock') {
        if (!unlockLives) return send(res, 404, { error: 'not found' })
        const result = await unlockLives()
        await onScheduleSaved?.()
        return send(res, 200, { ...result, schedule: presentSchedule(store, scheduler) })
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/schedule') return send(res, 200, presentSchedule(store, scheduler))
      if (req.method === 'PUT' && url.pathname === '/api/admin/schedule') {
        store.saveSchedule(await readBody(req))
        await onScheduleSaved?.()
        return send(res, 200, presentSchedule(store, scheduler))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/roles') return send(res, 200, store.listRoles())
      if (req.method === 'POST' && url.pathname === '/api/admin/roles') return send(res, 200, store.createRole())
      const roleActivate = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)\/activate$/)
      if (req.method === 'POST' && roleActivate) {
        if (room.getState().status !== 'idle') return send(res, 409, { error: '已有直播时不能更换开播角色' })
        if (!store.activateRole(decodeURIComponent(roleActivate[1]))) return send(res, 400, { error: '请选择已发布角色' })
        return send(res, 200, store.listRoles())
      }
      const roleCopy = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)\/copy$/)
      if (req.method === 'POST' && roleCopy) return send(res, 200, store.copyRole(decodeURIComponent(roleCopy[1])))
      const roleItem = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)$/)
      if (roleItem) {
        const id = decodeURIComponent(roleItem[1])
        if (req.method === 'GET') return send(res, 200, presentAdminRole(store.roleDetail(id)))
        if (req.method === 'PUT') return send(res, 200, store.saveRole(id, await readBody(req)))
        if (req.method === 'DELETE') {
          const live = room.getState()
          const active = store.listRoles().roles.find((role) => role.id === id && role.active)
          if (active && live.status !== 'idle') return send(res, 409, { error: '直播中不能删除当前角色' })
          return send(res, 200, store.deleteRole(id))
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/account-keys') return send(res, 200, store.adminAccountKeys())
      if (req.method === 'PUT' && url.pathname === '/api/admin/account-keys') {
        return send(res, 200, store.saveAccountKeys(await readBody(req)))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/tms') return send(res, 200, store.adminTms())
      if (req.method === 'PUT' && url.pathname === '/api/admin/tms') {
        return send(res, 200, store.saveTms(await readBody(req)))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/config') return send(res, 200, store.adminGuhwoo())
      if (req.method === 'PUT' && url.pathname === '/api/admin/config') {
        return send(res, 200, store.saveGuhwoo(await readBody(req)))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/voices') {
        const saved = store.loadGuhwoo()
        if (!saved.apiKey) return send(res, 400, { error: 'apiKey' })
        return send(res, 200, { voices: await voices(saved.apiKey) })
      }
      if (assetsDir && req.method === 'GET') {
        const pages = {
          '/watch': 'watch.html',
          '/dlm': 'dlm.html',
          '/': 'watch.html',
          ...(adminAccess ? { [adminAccess.path()]: 'admin.html' } : { '/admin': 'admin.html' }),
        }
        const relative = pages[url.pathname] || url.pathname.replace(/^[/\\]+/, '')
        const root = path.resolve(assetsDir)
        const file = path.resolve(root, relative)
        if ((file === root || file.startsWith(root + path.sep)) && fs.existsSync(file) && fs.statSync(file).isFile()) {
          res.writeHead(200, { 'content-type': contentTypes[path.extname(file)] || 'application/octet-stream' })
          fs.createReadStream(file).pipe(res)
          return
        }
      }
      send(res, 404, { error: 'not found' })
    } catch (error) {
      send(res, error.status || 400, { error: error.message, ...(error.conflicts ? { conflicts: error.conflicts } : {}) })
    }
  })
}

export function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      server.unref()
      resolve(`http://127.0.0.1:${server.address().port}`)
    })
  })
}
