import { connectPlayer, displayName, loginMessage } from './funloom.js'
import { openRoomSocket } from './room.js'
import { closedReason } from './whep.js'

const gate = document.querySelector<HTMLElement>('#gate')!
const studio = document.querySelector<HTMLElement>('#studio')!
const playerLine = document.querySelector<HTMLElement>('#player')!
const summary = document.querySelector<HTMLElement>('#summary')!
const warning = document.querySelector<HTMLElement>('#warning')!
const caption = document.querySelector<HTMLElement>('#caption')!
const start = document.querySelector<HTMLButtonElement>('#start')!
const stop = document.querySelector<HTMLButtonElement>('#stop')!
const error = document.querySelector<HTMLElement>('#error')!
const log = document.querySelector<HTMLElement>('#log')!

type Player = { id: string; nickname: string; avatarUrl: string | null }
let player: Player | null = null
let socket: WebSocket | null = null

function addChat(text: string) {
  const item = document.createElement('li')
  item.textContent = text
  log.prepend(item)
}

async function boot() {
  const funloom = await fetch('/api/funloom').then((response) => response.json())
  if (!funloom.configured) {
    gate.textContent = '请先在管理后台填写 Funloom 登录参数'
    return
  }
  try {
    const session = await connectPlayer(funloom)
    player = session.player
    session.game.on('SESSION_ENDED', () => {
      socket?.close()
      studio.hidden = true
      gate.textContent = 'Funloom 会话已结束，请从入口重新进入'
    })
    window.addEventListener('beforeunload', () => session.game.dispose())
  } catch (reason) {
    const code = reason && typeof reason === 'object' && 'code' in reason ? String(reason.code) : ''
    gate.textContent = code === 'NOT_HOSTED' ? loginMessage(code) : loginMessage('OTHER')
    return
  }
  const character = await fetch('/api/guhwoo').then((response) => response.json())
  gate.hidden = true
  studio.hidden = false
  playerLine.textContent = displayName(player)
  summary.textContent = character.configured
    ? `${character.description} / ${character.voice} / ${character.aspectRatio}`
    : '请先在管理后台完成 Guhwoo 配置'
  start.disabled = !character.configured
  socket = openRoomSocket(player, (event) => {
    if (event.type === 'speech') caption.textContent = event.say
    if (event.type === 'chat') addChat(`${event.nickname}: ${event.text}`)
    if (event.type === 'session.warning') warning.textContent = '约 60 秒后结束'
    if (event.type === 'session.closed') warning.textContent = closedReason(event.reason)
    if (event.type === 'error') error.textContent = event.error
    if (event.type === 'live.state') {
      start.disabled = event.status !== 'idle' || !character.configured
      stop.disabled = event.status === 'idle'
    }
  })
}

start.addEventListener('click', async () => {
  if (!player) return
  error.textContent = ''
  const response = await fetch('/api/live', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerId: player.id, nickname: player.nickname, avatarUrl: player.avatarUrl }),
  })
  const body = await response.json()
  if (!response.ok) error.textContent = body.error || '开播失败'
})

stop.addEventListener('click', async () => {
  if (!player) return
  error.textContent = ''
  const response = await fetch('/api/live', {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerId: player.id }),
  })
  const body = await response.json()
  if (!response.ok) error.textContent = body.error || '停播失败'
})

boot()
