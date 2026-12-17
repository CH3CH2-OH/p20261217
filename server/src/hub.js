import { WebSocketServer } from 'ws'

export function attachHub(server, { room, allowedOrigins }) {
  const wss = new WebSocketServer({ noServer: true })
  const sockets = new Set()
  room.subscribe((event) => {
    const data = JSON.stringify(event)
    for (const socket of sockets) {
      if (socket.readyState === 1 && socket.saidHello) socket.send(data)
    }
  })
  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname !== '/ws' || (origin && !allowedOrigins.includes(origin))) {
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.saidHello = false
      sockets.add(ws)
      ws.on('close', () => sockets.delete(ws))
      ws.on('message', async (raw) => {
        let message
        try { message = JSON.parse(raw.toString()) } catch { return }
        if (message.type === 'hello') {
          ws.saidHello = true
          ws.player = { playerId: message.playerId, nickname: message.nickname, avatarUrl: message.avatarUrl }
          ws.send(JSON.stringify({ type: 'live.state', ...room.getState() }))
          return
        }
        if (message.type === 'chat') {
          if (!ws.saidHello) {
            ws.send(JSON.stringify({ type: 'error', error: '请先完成登录' }))
            return
          }
          try {
            await room.chat(ws.player, message.text || '')
          } catch (error) {
            ws.send(JSON.stringify({ type: 'error', error: error.message }))
          }
        }
      })
    })
  })
}
