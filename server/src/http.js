import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { timingSafeEqual } from 'node:crypto'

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

export function createApp({ store, adminToken, allowedOrigins, room, voices, assetsDir = null }) {
  return http.createServer(async (req, res) => {
    applyCors(req, res, allowedOrigins)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    const url = new URL(req.url, 'http://localhost')
    try {
      if (req.method === 'GET' && url.pathname === '/api/funloom') return send(res, 200, store.publicFunloom())
      if (req.method === 'GET' && url.pathname === '/api/guhwoo') return send(res, 200, store.publicGuhwoo())
      if (req.method === 'GET' && url.pathname === '/api/live') return send(res, 200, room.getState())
      if (req.method === 'POST' && url.pathname === '/api/live') {
        const body = await readBody(req)
        if (typeof body.playerId !== 'string' || !body.playerId.trim()) return send(res, 400, { error: 'playerId' })
        if (typeof body.nickname !== 'string') return send(res, 400, { error: 'nickname' })
        if (!(body.avatarUrl === null || (typeof body.avatarUrl === 'string' && body.avatarUrl.startsWith('https://')))) {
          return send(res, 400, { error: 'avatarUrl' })
        }
        const state = await room.start({
          playerId: body.playerId.trim(),
          nickname: body.nickname,
          avatarUrl: body.avatarUrl,
        }, store.loadGuhwoo())
        return send(res, 200, state)
      }
      if (req.method === 'DELETE' && url.pathname === '/api/live') {
        const body = await readBody(req)
        return send(res, 200, await room.stop(body.playerId))
      }
      if (url.pathname.startsWith('/api/admin/') && !authorized(req, adminToken)) {
        return send(res, 401, { error: '口令不正确' })
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/funloom') return send(res, 200, store.adminFunloom())
      if (req.method === 'PUT' && url.pathname === '/api/admin/funloom') {
        return send(res, 200, store.saveFunloom(await readBody(req)))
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
        const pages = { '/admin': 'admin.html', '/host': 'host.html', '/watch': 'watch.html', '/': 'host.html' }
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
