import { WebSocketServer } from 'ws'
import { isAllowedOrigin } from './origins.js'
import { addKk, kkAmount } from './kkAmount.js'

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

export function attachHub(server, { room, allowedOrigins, viewer = () => null, virtualOnline = () => 0, chargeDanmaku = null, quoteDanmaku = null, collectDanmaku = null, releaseDanmaku = null, moderateChat = null, chatMute = null, now = () => Date.now(), onPublish = () => {}, onSpend = null, onWatch = () => {}, onDanmaku = () => {} } = {}) {
  const wss = new WebSocketServer({ noServer: true })
  const sockets = new Set()
  const contributions = new Map()
  const danmaku = []
  const holds = new Map()
  const mines = new Map()
  let peakViewers = 0
  let chatCount = 0
  const send = (socket, event) => {
    if (socket.readyState === 1) socket.send(JSON.stringify(event))
  }
  function rememberDanmaku(event) {
    if (event?.from === 'character') return
    if (!DANMAKU_TIERS.has(event?.tier)) return
    const item = {
      nickname: event.nickname || '',
      avatarUrl: event.avatarUrl || '',
      text: event.text || '',
      tier: event.tier,
      seconds: Number.isInteger(event.seconds) ? event.seconds : 0,
      sentAt: now(),
    }
    const price = kkAmount(event.price)
    if (price !== null) item.price = price
    if (typeof event.id === 'string' && event.id) item.id = event.id
    danmaku.push(item)
    const kept = visibleDanmaku(danmaku, now())
    danmaku.length = 0
    danmaku.push(...kept)
  }
  function forgetDanmaku(id) {
    const index = danmaku.findIndex((item) => item.id === id)
    if (index >= 0) danmaku.splice(index, 1)
  }
  function mineList(playerId) {
    const id = String(playerId || '')
    if (!id) return []
    if (!mines.has(id)) mines.set(id, [])
    return mines.get(id)
  }
  function rememberMine(playerId, item) {
    const list = mineList(playerId)
    if (!item?.id || list.some((entry) => entry.id === item.id)) return
    list.unshift(item)
  }
  function markMine(playerId, id, status) {
    const item = mineList(playerId).find((entry) => entry.id === id)
    if (item) item.status = status
  }
  function sendMine(socket) {
    const playerId = socket.player?.playerId
    if (!playerId) return
    send(socket, { type: 'danmaku.mine', items: mineList(playerId) })
  }
  function publish(event) {
    onPublish(event)
    for (const socket of sockets) send(socket, event)
  }
  function sendDanmaku(socket) {
    for (const item of visibleDanmaku(danmaku, now())) send(socket, { type: 'danmaku', ...item })
  }
  function currentAudience() {
    return audienceSnapshot(sockets, Number(virtualOnline()) || 0, contributions)
  }
  function rememberPeak(event) {
    if (room.getState?.().status !== 'live') return event
    peakViewers = Math.max(peakViewers, event.count)
    return event
  }
  const publishAudience = () => {
    const event = rememberPeak(currentAudience())
    for (const socket of sockets) send(socket, event)
  }
  function kickAccount(playerId, keep = null) {
    const id = String(playerId || '')
    if (!id) return
    let changed = false
    for (const socket of sockets) {
      if (socket === keep) continue
      if (socket.player?.playerId !== id) continue
      send(socket, { type: 'session.replaced', message: '再其他端登陆了' })
      socket.player = null
      socket.chatToken = ''
      changed = true
    }
    if (changed) publishAudience()
  }
  function kickAll(message) {
    const text = String(message || '再其他端登陆了')
    let changed = false
    for (const socket of sockets) {
      if (!socket.player) continue
      send(socket, { type: 'session.replaced', message: text })
      socket.player = null
      socket.chatToken = ''
      changed = true
    }
    if (changed) publishAudience()
  }
  room.subscribe((event) => {
    if (event.type === 'chat') rememberDanmaku(event)
    if (event.type === 'live.state' && event.status === 'starting') danmaku.length = 0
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
          onWatch({ playerId: '', ip: ws.ip })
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
          kickAccount(player.id, ws)
          send(ws, { type: 'live.state', ...room.getState() })
          publishAudience()
          sendDanmaku(ws)
          sendMine(ws)
          onWatch({ playerId: player.id, ip: ws.ip })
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
            if (typeof chatMute === 'function') {
              const mute = chatMute(ws.player.playerId)
              if (mute?.muted) throw httpError(403, mute.notice || '禁止发言')
            }
            const itemId = typeof message.itemId === 'string' ? message.itemId.trim() : ''
            let tier = ''
            let seconds = 0
            let price = null
            const messageId = typeof message.idempotencyKey === 'string' ? message.idempotencyKey : ''
            let quoted = null
            if (itemId) {
              if (room.getState?.().status !== 'live') throw httpError(409, '当前没有直播')
              const fast = typeof quoteDanmaku === 'function' && typeof collectDanmaku === 'function'
              if (!fast && typeof chargeDanmaku !== 'function') throw httpError(503, '弹幕暂时无法购买')
            } else if (typeof message.tier === 'string' && message.tier) {
              throw httpError(400, '请选择弹幕挡位')
            }
            if (typeof moderateChat === 'function') {
              let verdict = { allow: true }
              try {
                verdict = await moderateChat(text, messageId)
              } catch {
                verdict = { allow: true }
              }
              if (verdict?.allow === false) throw httpError(400, '评论未通过审核')
            }
            if (itemId) {
              const fast = typeof quoteDanmaku === 'function' && typeof collectDanmaku === 'function'
              const paid = fast
                ? await quoteDanmaku(ws.chatToken, { itemId, idempotencyKey: message.idempotencyKey })
                : await chargeDanmaku(ws.chatToken, { itemId, idempotencyKey: message.idempotencyKey })
              quoted = fast ? paid : null
              tier = typeof paid?.tier === 'string' ? paid.tier : ''
              seconds = paid?.seconds
              price = paid?.price
              send(ws, {
                type: 'danmaku.paid',
                id: quoted ? messageId : undefined,
                balance: paid?.balance,
                currency: paid?.currency || 'diamonds',
                price: paid?.price,
                seconds: paid?.seconds,
                tier,
                name: paid?.name || '',
              })
              if (quoted && messageId) {
                holds.set(messageId, { socket: ws, chatToken: ws.chatToken, playerId: ws.player.playerId, itemId, quoted, collecting: false })
                if (DANMAKU_TIERS.has(tier)) {
                  rememberMine(ws.player.playerId, {
                    id: messageId,
                    tier,
                    text,
                    seconds: Number.isInteger(seconds) ? seconds : 0,
                    price: kkAmount(price) ?? 0,
                    sentAt: now(),
                    status: 'waiting',
                  })
                }
              }
            }
            if (quoted && messageId) {
              onSpend?.({
                playerId: ws.player.playerId,
                nickname: ws.player.nickname,
                key: messageId,
                itemId,
                name: quoted.name || '',
                tier,
                price,
                text,
                status: 'quoted',
              })
              if (!DANMAKU_TIERS.has(tier)) readDanmaku({ id: messageId }, { keepVisible: true })
            }
            await room.chat(ws.player, text, tier, seconds, price, messageId)
            if (room.getState?.().status === 'live') {
              chatCount += 1
              onDanmaku(tier)
            }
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
    const value = kkAmount(amount)
    if (!id || value === null || value <= 0) return
    contributions.set(id, addKk(contributions.get(id) || 0, value))
    publishAudience()
  }
  function readDanmaku(line, options = {}) {
    const id = typeof line?.id === 'string' ? line.id : ''
    const hold = id ? holds.get(id) : null
    if (!hold || typeof collectDanmaku !== 'function') return
    const ordinary = !DANMAKU_TIERS.has(hold.quoted?.tier)
    if (ordinary || options.keepVisible === true) hold.keepVisible = true
    if (hold.charge) return ordinary ? undefined : hold.charge
    hold.collecting = true
    hold.charge = (async () => {
      try {
        const paid = await collectDanmaku(hold.chatToken, { itemId: hold.itemId, idempotencyKey: id })
        holds.delete(id)
        if (DANMAKU_TIERS.has(hold.quoted?.tier)) markMine(hold.playerId, id, 'replied')
        if (kkAmount(paid?.balance) !== null && paid.balance !== hold.quoted.balance) {
          send(hold.socket, {
            type: 'danmaku.paid',
            id,
            balance: paid.balance,
            currency: paid.currency || 'diamonds',
            price: paid.price,
            seconds: paid.seconds,
            tier: paid.tier,
            name: paid.name || '',
          })
        }
      } catch (error) {
        hold.collecting = false
        hold.charge = null
        if (error?.status === 502) {
          hold.pendingCharge = true
          throw error
        }
        holds.delete(id)
        if (!hold.keepVisible) {
          forgetDanmaku(id)
          publish({ type: 'chat.removed', id })
          publish({ type: 'danmaku.removed', id })
        }
        send(hold.socket, {
          type: 'danmaku.returned',
          id,
          ...(kkAmount(error.balance) !== null ? { balance: error.balance } : {}),
          currency: 'diamonds',
          price: hold.quoted?.price,
        })
        throw error
      }
    })()
    if (ordinary) {
      hold.charge.catch(() => {})
      return
    }
    return hold.charge
  }
  async function returnDanmaku(line, reason = 'timeout') {
    const id = typeof line?.id === 'string' ? line.id : ''
    const hold = id ? holds.get(id) : null
    if (!hold || hold.collecting) return
    if (hold.pendingCharge || !DANMAKU_TIERS.has(hold.quoted?.tier)) {
      try {
        await readDanmaku(line)
      } catch (error) {
        if (error?.status === 502) return
        throw error
      }
      forgetDanmaku(id)
      publish({ type: 'chat.removed', id })
      return
    }
    holds.delete(id)
    let released = null
    if (typeof releaseDanmaku === 'function') {
      released = await releaseDanmaku(hold.chatToken, { idempotencyKey: id }).catch(() => null)
    }
    markMine(hold.playerId, id, 'returned')
    forgetDanmaku(id)
    publish({ type: 'chat.removed', id })
    publish({ type: 'danmaku.removed', id })
    send(hold.socket, {
      type: 'danmaku.returned',
      id,
      reason: reason === 'ended' ? 'ended' : 'timeout',
      balance: released?.balance,
      currency: released?.currency || 'diamonds',
      price: hold.quoted?.price,
    })
  }
  return {
    publishAudience,
    kickAccount,
    kickAll,
    broadcast,
    addContribution,
    readDanmaku,
    returnDanmaku,
    sessionStats: () => ({ viewers: peakViewers, chats: chatCount }),
    capturePeak() {
      rememberPeak(currentAudience())
    },
    resetSessionStats() {
      peakViewers = 0
      chatCount = 0
    },
    watchingVisitors() {
      return [...sockets]
        .filter((socket) => socket.readyState === 1 && socket.watching)
        .map((socket) => ({ playerId: socket.player?.playerId || '', ip: socket.ip }))
    },
  }
}
