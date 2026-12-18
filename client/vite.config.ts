import { defineConfig } from 'vite'

const apiOrigin = process.env.LIVE_API_ORIGIN || 'http://127.0.0.1:3000'

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        admin: 'admin.html',
        watch: 'watch.html',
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
})
