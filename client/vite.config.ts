import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const apiOrigin = process.env.LIVE_API_ORIGIN || 'http://127.0.0.1:3000'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const accessFile = path.join(root, 'data', 'adminAccess.json')

function adminPagePath() {
  try {
    const saved = JSON.parse(fs.readFileSync(accessFile, 'utf8'))
    if (typeof saved?.path === 'string' && /^\/m\/[0-9a-f]{24}$/.test(saved.path)) return saved.path
  } catch {}
  const next = { path: `/m/${randomBytes(12).toString('hex')}`, allowIps: [] }
  fs.mkdirSync(path.dirname(accessFile), { recursive: true })
  fs.writeFileSync(accessFile, JSON.stringify(next, null, 2) + '\n')
  return next.path
}

function keepQuery(url, page) {
  const query = url.includes('?') ? url.slice(url.indexOf('?')) : ''
  return page + query
}

export default defineConfig({
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        admin: 'admin.html',
        watch: 'watch.html',
        dlm: 'dlm.html',
      },
    },
  },
  server: {
    host: true,
    allowedHosts: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': apiOrigin,
      '/media': apiOrigin,
      '/ws': {
        target: apiOrigin.replace(/^http/, 'ws'),
        ws: true,
        configure(proxy) {
          proxy.on('proxyReqWs', (proxyReq, req) => {
            const forwarded = req.headers['x-forwarded-for']
            const ip = (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) || req.socket.remoteAddress || ''
            if (ip) proxyReq.setHeader('x-forwarded-for', ip)
          })
        },
      },
    },
  },
  plugins: [{
    name: 'live-pages',
    configureServer(server) {
      const pagePath = adminPagePath()
      server.middlewares.use((req, _res, next) => {
        const url = req.url || ''
        if (url === '/dlm' || url.startsWith('/dlm?')) req.url = keepQuery(url, '/dlm.html')
        if (url === pagePath || url.startsWith(pagePath + '?')) req.url = keepQuery(url, '/admin.html')
        next()
      })
    },
  }],
})
