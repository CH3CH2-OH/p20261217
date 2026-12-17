import { connectPlayer, displayName, loginMessage } from './funloom.js'
import { openRoomSocket } from './room.js'
import { closedReason, watchStream } from './whep.js'

const gate = document.querySelector<HTMLElement>('#gate')!
const studio = document.querySelector<HTMLElement>('#studio')!
const playerLine = document.querySelector<HTMLElement>('#player')!
const video = document.querySelector<HTMLVideoElement>('#video')!
const caption = document.querySelector<HTMLElement>('#caption')!
const status = document.querySelector<HTMLElement>('#status')!
const chat = document.querySelector<HTMLFormElement>('#chat')!
const error = document.querySelector<HTMLElement>('#error')!
const log = document.querySelector<HTMLElement>('#log')!
const send = chat.querySelector('button')!

let socket: WebSocket | null = null
let stopPlayback: (() => void) | null = null
let live = false

function addChat(text: string) {
  const item = document.createElement('li')
  item.textContent = text
  log.prepend(item)
}

async function play(whepUrl: string) {
  stopPlayback?.()
  stopPlayback = null
  try {
    stopPlayback = await watchStream(video, whepUrl)
  } catch (reason) {
    status.textContent = reason instanceof Error ? reason.message : '播放失败'
  }
}

async function boot() {
  const funloom = await fetch('/api/funloom').then((response) => response.json())
  if (!funloom.configured) {
    gate.textContent = '请先在管理后台填写 Funloom 登录参数'
    return
  }
  let player
  let game
  try {
    const session = await connectPlayer(funloom)
    player = session.player
    game = session.game
  } catch (reason) {
    const code = reason && typeof reason === 'object' && 'code' in reason ? String(reason.code) : ''
    gate.textContent = code === 'NOT_HOSTED' ? loginMessage(code) : loginMessage('OTHER')
    return
  }
  gate.hidden = true
  studio.hidden = false
  playerLine.textContent = displayName(player)
  game.on('SESSION_ENDED', () => {
    stopPlayback?.()
    socket?.close()
    studio.hidden = true
    gate.hidden = false
    gate.textContent = 'Funloom 会话已结束，请从入口重新进入'
  })
  window.addEventListener('beforeunload', () => {
    stopPlayback?.()
    game.dispose()
  })
  socket = openRoomSocket(player, (event) => {
    if (event.type === 'speech') caption.textContent = event.say
    if (event.type === 'chat') addChat(`${event.nickname}: ${event.text}`)
    if (event.type === 'error') error.textContent = event.error
    if (event.type === 'session.closed') {
      live = false
      send.disabled = true
      stopPlayback?.()
      status.textContent = closedReason(event.reason)
    }
    if (event.type === 'live.state') {
      live = event.status === 'live' && Boolean(event.whepUrl)
      send.disabled = !live
      status.textContent = live ? '' : (event.status === 'idle' ? '当前没有直播' : event.status)
      if (live) play(event.whepUrl)
      if (!live) stopPlayback?.()
    }
  })
}

chat.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = String(new FormData(chat).get('text') || '')
  if (!socket || socket.readyState !== WebSocket.OPEN) return
  socket.send(JSON.stringify({ type: 'chat', text }))
  chat.reset()
})

boot()
