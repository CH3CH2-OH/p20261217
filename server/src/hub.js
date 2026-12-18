import { WebSocketServer } from 'ws'
import { isAllowedOrigin } from './origins.js'

export function normalizeIp(value) {
  const ip = String(value || '').trim()
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip
}

function clientIp(req) {
  const remote = normalizeIp(req.socket?.remoteAddress)
  const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
    ? normalizeIp(req.headers['x-forwarded-for'].split(',')[0])
    : ''
  if (forwarded && (remote === '127.0.0.1' || remote === '::1')) return forwarded
  return remote
}

function viewerLabel(player) {
  if (!player) return { nickname: '游客', avatarUrl: '' }
  const nickname = String(player.nickname || '').trim() || `玩家${String(player.playerId || '').slice(0, 6)}`
  return { nickname, avatarUrl: String(player.avatarUrl || '') }
}

function viewerKey(socket) {
  if (socket.player?.playerId) return `user:${socket.player.playerId}`
  return `ip:${normalizeIp(socket.ip)}`
}

const VIRTUAL_NAMES = [
  '林晓彤', '陈子轩', '周雨桐', '吴思远', '郑可欣', '王浩然', '李诗涵', '张俊杰', '刘欣怡', '赵博文',
  '孙雅婷', '马明哲', '朱静怡', '胡宇轩', '郭嘉怡', '何子墨', '高婉清', '罗景行', '梁沐阳', '宋清禾',
]

function virtualAvatar(nickname, index) {
  const hue = (index * 47 + 18) % 360
  const next = (hue + 36) % 360
  const initial = nickname.slice(0, 1)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="hsl(${hue},72%,64%)"/><stop offset="100%" stop-color="hsl(${next},68%,42%)"/></linearGradient></defs><circle cx="32" cy="32" r="32" fill="url(#g)"/><text x="32" y="42" text-anchor="middle" font-size="28" fill="#fff" font-family="sans-serif">${initial}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export function virtualViewers(count) {
  const total = Number.isInteger(count) && count > 0 ? Math.min(count, VIRTUAL_NAMES.length) : 0
  return Array.from({ length: total }, (_, index) => {
    const nickname = VIRTUAL_NAMES[index]
    return { nickname, avatarUrl: virtualAvatar(nickname, index) }
  })
}

export function audienceSnapshot(sockets, virtualOnline = 0, contributions = new Map()) {
  const seen = new Set()
  const viewers = []
  for (const socket of sockets) {
    if (socket.readyState !== 1 || !socket.watching) continue
    const key = viewerKey(socket)
    if (seen.has(key)) continue
    seen.add(key)
    const playerId = socket.player?.playerId || ''
    viewers.push({
      ...viewerLabel(socket.player),
      playerId,
      contribution: playerId ? Number(contributions.get(playerId) || 0) : 0,
    })
  }
  const extra = Number.isInteger(virtualOnline) && virtualOnline > 0 ? virtualOnline : 0
  const listed = [...viewers, ...virtualViewers(extra).map((viewer) => ({ ...viewer, playerId: '', contribution: 0 }))]
    .sort((left, right) => right.contribution - left.contribution)
    .slice(0, 100)
  return { type: 'audience', count: viewers.length + extra, viewers: listed }
}

const DANMAKU_TIERS = new Set(['blue', 'green', 'yellow', 'red'])

export function visibleDanmaku(items, now) {
  const active = []
  for (const item of items || []) {
    if (!DANMAKU_TIERS.has(item?.tier)) continue
    const seconds = item.seconds
    if (Number.isInteger(seconds) && seconds > 0 && now >= item.sentAt + seconds * 1000) continue
    active.push(item)
  }
  return active.slice(-20)
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

export function attachHub(server, { room, allowedOrigins, viewer = () => null, virtualOnline = () => 0, chargeDanmaku = null, now = () => Date.now() } = {}) {
  const wss = new WebSocketServer({ noServer: true })
  const sockets = new Set()
  const contributions = new Map()
  const danmaku = []
  let peakViewers = 0
  let chatCount = 0
  const send = (socket, event) => {
    if (socket.readyState === 1) socket.send(JSON.stringify(event))
  }
  function rememberDanmaku(event) {
    if (!DANMAKU_TIERS.has(event?.tier)) return
    const item = {
      nickname: event.nickname || '',
      avatarUrl: event.avatarUrl || '',
      text: event.text || '',
      tier: event.tier,
      seconds: Number.isInteger(event.seconds) ? event.seconds : 0,
      sentAt: now(),
    }
    if (Number.isInteger(event.price)) item.price = event.price
    danmaku.push(item)
    const kept = visibleDanmaku(danmaku, now())
    danmaku.length = 0
    danmaku.push(...kept)
  }
  function sendDanmaku(socket) {
    for (const item of visibleDanmaku(danmaku, now())) send(socket, { type: 'danmaku', ...item })
  }
  const publishAudience = () => {
    const event = audienceSnapshot(sockets, Number(virtualOnline()) || 0, contributions)
    if (room.getState?.().status === 'live') peakViewers = Math.max(peakViewers, event.count)
    for (const socket of sockets) send(socket, event)
  }
  room.subscribe((event) => {
    if (event.type === 'chat') rememberDanmaku(event)
    for (const socket of sockets) send(socket, event)
    if (event.type === 'live.state' && event.status !== 'live' && event.status !== 'starting' && contributions.size) {
      contributions.clear()
      publishAudience()
    }
  })
  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname !== '/ws' || !isAllowedOrigin(origin, allowedOrigins)) {
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.ip = clientIp(req)
      sockets.add(ws)
      ws.on('close', () => {
        const watching = ws.watching
        sockets.delete(ws)
        if (watching) publishAudience()
      })
      ws.on('message', async (raw) => {
        let message
        try { message = JSON.parse(raw.toString()) } catch { return }
        if (message.type === 'watch') {
          ws.watching = true
          send(ws, { type: 'live.state', ...room.getState() })
          publishAudience()
          sendDanmaku(ws)
          return
        }
        if (message.type === 'hello') {
          const player = viewer(message.chatToken)
          if (!player) {
            send(ws, { type: 'error', error: '请先完成登录' })
            return
          }
          ws.watching = true
          ws.chatToken = typeof message.chatToken === 'string' ? message.chatToken : ''
          ws.player = { playerId: player.id, nickname: player.nickname, avatarUrl: player.avatarUrl }
          send(ws, { type: 'live.state', ...room.getState() })
          publishAudience()
          sendDanmaku(ws)
          return
        }
        if (message.type === 'chat') {
          if (!ws.player) {
            send(ws, { type: 'error', error: '请先完成登录' })
            return
          }
          try {
            const text = String(message.text || '').trim()
            if (!text) throw httpError(400, '评论不能为空')
            if ([...text].length > 200) throw httpError(400, '评论不能超过 200 字')
            const itemId = typeof message.itemId === 'string' ? message.itemId.trim() : ''
            let tier = ''
            let seconds = 0
            let price = null
            if (itemId) {
              if (typeof chargeDanmaku !== 'function') throw httpError(503, '弹幕暂时无法购买')
              const paid = await chargeDanmaku(ws.chatToken, { itemId, idempotencyKey: message.idempotencyKey })
              tier = typeof paid?.tier === 'string' ? paid.tier : ''
              seconds = paid?.seconds
              price = paid?.price
              send(ws, {
                type: 'danmaku.paid',
                balance: paid?.balance,
                currency: paid?.currency || 'diamonds',
                price: paid?.price,
                seconds: paid?.seconds,
                tier,
                name: paid?.name || '',
              })
            } else if (typeof message.tier === 'string' && message.tier) {
              throw httpError(400, '请选择弹幕挡位')
            }
            await room.chat(ws.player, text, tier, seconds, price)
            if (room.getState?.().status === 'live') chatCount += 1
          } catch (error) {
            send(ws, { type: 'error', error: error.message })
          }
        }
      })
    })
  })
  const broadcast = (event) => {
    for (const socket of sockets) {
      if (socket.watching) send(socket, event)
    }
  }
  function addContribution(playerId, amount) {
    const id = String(playerId || '')
    if (!id || !Number.isInteger(amount) || amount <= 0) return
    contributions.set(id, (contributions.get(id) || 0) + amount)
    publishAudience()
  }
  return {
    publishAudience,
    broadcast,
    addContribution,
    sessionStats: () => ({ viewers: peakViewers, chats: chatCount }),
    resetSessionStats() {
      peakViewers = 0
      chatCount = 0
    },
  }
}
