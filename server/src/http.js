import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { formatNextStart, isInsideSchedule, nextBroadcastStart } from './broadcastSchedule.js'
import { isAllowedOrigin } from './origins.js'

function authorized(req, adminToken) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!adminToken || !token) return false
  const left = Buffer.from(token)
  const right = Buffer.from(adminToken)
  return left.length === right.length && timingSafeEqual(left, right)
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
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

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

function needsAdmin(method, pathname) {
  if (pathname.startsWith('/api/admin/')) return true
  return pathname === '/api/live/control' || (pathname === '/api/live' && (method === 'POST' || method === 'DELETE'))
}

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

function presentLive(store, room, catalog, now = new Date()) {
  const schedule = store.loadSchedule()
  const aspect = store.publicGuhwoo().aspectRatio
  const next = nextBroadcastStart(schedule, now)
  return {
    ...room.getState(),
    aspectRatio: aspect === '16:9' ? '16:9' : '9:16',
    nextStart: formatNextStart(next),
    replayUrl: schedule.replayUrl || null,
    replays: catalog?.publicReplays?.() || [],
    records: store.broadcastRecords(),
    hostName: store.publicGuhwoo().hostName || '',
  }
}

function sendRecording(req, res, file) {
  const stat = fs.statSync(file)
  const total = stat.size
  const common = { 'content-type': 'video/x-flv', 'accept-ranges': 'bytes', 'cache-control': 'no-cache' }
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
  return {
    ...saved,
    active: saved.enabled && isInsideSchedule(saved, new Date()),
    lastError: scheduler?.lastError?.() || null,
  }
}

export function createApp({ store, adminToken, allowedOrigins, room, voices, assetsDir = null, media = null, funloomLogin = null, scheduler = null, onScheduleSaved = null, catalog = null, shop = null }) {
  return http.createServer(async (req, res) => {
    applyCors(req, res, allowedOrigins)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    const url = new URL(req.url, 'http://localhost')
    try {
      if (needsAdmin(req.method, url.pathname) && !authorized(req, adminToken)) {
        return send(res, 401, { error: '口令不正确' })
      }
      const recordingPrefix = '/media/recordings/'
      if (req.method === 'GET' && url.pathname.startsWith(recordingPrefix)) {
        const id = decodeURIComponent(url.pathname.slice(recordingPrefix.length))
        const file = catalog?.fileForPublic(id)
        if (!file) return send(res, 404, { error: 'not found' })
        sendRecording(req, res, file)
        return
      }
      if (req.method === 'GET' && url.pathname === '/media/live.flv') {
        const streamName = media?.streamName?.()
        if (!media || !streamName) return send(res, 404, { error: 'not found' })
        proxyFlv(req, res, media.httpPort, streamName)
        return
      }
      if (req.method === 'GET' && url.pathname === '/api/funloom') return send(res, 200, store.publicFunloom())
      if (funloomLogin && req.method === 'GET' && url.pathname === '/api/funloom/login') return send(res, 200, funloomLogin.config())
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
      if (shop && req.method === 'GET' && url.pathname === '/api/products') return send(res, 200, await shop.publicList())
      if (shop && req.method === 'GET' && url.pathname === '/api/funloom/wallet') return send(res, 200, await shop.wallet(chatToken(req)))
      if (shop && req.method === 'POST' && url.pathname === '/api/funloom/recharge') {
        return send(res, 200, await shop.recharge(chatToken(req), req.headers.origin || ''))
      }
      if (shop && req.method === 'POST' && url.pathname === '/api/gifts') {
        return send(res, 200, await shop.gift(chatToken(req), await readBody(req)))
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
        return send(res, 200, await room.stop())
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/live') return send(res, 200, await room.adminState())
      if (req.method === 'GET' && url.pathname === '/api/admin/funloom') return send(res, 200, store.adminFunloom())
      if (req.method === 'PUT' && url.pathname === '/api/admin/funloom') {
        return send(res, 200, store.saveFunloom(await readBody(req)))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/recordings') {
        return send(res, 200, { recordings: catalog?.list() || [] })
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
          return send(res, 200, { recordings: catalog.list() })
        }
        if (req.method === 'DELETE') return send(res, 200, { recordings: catalog.remove(id) })
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/schedule') return send(res, 200, presentSchedule(store, scheduler))
      if (req.method === 'PUT' && url.pathname === '/api/admin/schedule') {
        store.saveSchedule(await readBody(req))
        await onScheduleSaved?.()
        return send(res, 200, presentSchedule(store, scheduler))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/roles') return send(res, 200, store.listRoles())
      if (req.method === 'POST' && url.pathname === '/api/admin/roles') return send(res, 200, store.createRole())
      const roleCopy = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)\/copy$/)
      if (req.method === 'POST' && roleCopy) return send(res, 200, store.copyRole(decodeURIComponent(roleCopy[1])))
      const roleItem = url.pathname.match(/^\/api\/admin\/roles\/([^/]+)$/)
      if (roleItem) {
        const id = decodeURIComponent(roleItem[1])
        if (req.method === 'GET') return send(res, 200, store.roleDetail(id))
        if (req.method === 'PUT') return send(res, 200, store.saveRole(id, await readBody(req)))
        if (req.method === 'DELETE') {
          const live = room.getState()
          const active = store.listRoles().roles.find((role) => role.id === id && role.active)
          if (active && live.status !== 'idle') return send(res, 409, { error: '直播中不能删除当前角色' })
          return send(res, 200, store.deleteRole(id))
        }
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
        const pages = { '/admin': 'admin.html', '/watch': 'watch.html', '/': 'watch.html' }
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
      send(res, error.status || 400, { error: error.message })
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
