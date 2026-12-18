import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { inBroadcastWindow } from './broadcastSchedule.js'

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
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'Origin')
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS')
    res.setHeader('access-control-allow-headers', 'authorization,content-type')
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

function presentSchedule(store, scheduler) {
  const saved = store.loadSchedule()
  return {
    ...saved,
    active: saved.enabled && inBroadcastWindow(saved.startTime, saved.endTime, new Date()),
    lastError: scheduler?.lastError?.() || null,
  }
}

export function createApp({ store, adminToken, allowedOrigins, room, voices, assetsDir = null, media = null, funloomLogin = null, scheduler = null }) {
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
      if (req.method === 'GET' && url.pathname === '/api/guhwoo') return send(res, 200, store.publicGuhwoo())
      if (req.method === 'GET' && url.pathname === '/api/live') return send(res, 200, room.getState())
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
      if (req.method === 'GET' && url.pathname === '/api/admin/schedule') return send(res, 200, presentSchedule(store, scheduler))
      if (req.method === 'PUT' && url.pathname === '/api/admin/schedule') {
        store.saveSchedule(await readBody(req))
        return send(res, 200, presentSchedule(store, scheduler))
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
