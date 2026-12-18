import { WebSocketServer } from 'ws'

export function attachHub(server, { room, allowedOrigins, viewer = () => null }) {
  const wss = new WebSocketServer({ noServer: true })
  const sockets = new Set()
  room.subscribe((event) => {
    const data = JSON.stringify(event)
    for (const socket of sockets) {
      if (socket.readyState === 1) socket.send(data)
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
      sockets.add(ws)
      ws.on('close', () => sockets.delete(ws))
      ws.on('message', async (raw) => {
        let message
        try { message = JSON.parse(raw.toString()) } catch { return }
        if (message.type === 'watch') {
          ws.send(JSON.stringify({ type: 'live.state', ...room.getState() }))
          return
        }
        if (message.type === 'hello') {
          const player = viewer(message.chatToken)
          if (!player) {
            ws.send(JSON.stringify({ type: 'error', error: '请先完成登录' }))
            return
          }
          ws.player = { playerId: player.id, nickname: player.nickname, avatarUrl: player.avatarUrl }
          ws.send(JSON.stringify({ type: 'live.state', ...room.getState() }))
          return
        }
        if (message.type === 'chat') {
          if (!ws.player) {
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
