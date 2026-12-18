import { callbackProblem, displayName, viewerExternalUserId } from './funloom.js'
import { openRoomSocket } from './room.js'
import { playPlatformStream } from './flvPlayer.js'
import { closedReason } from './whep.js'

const gate = document.querySelector<HTMLElement>('#gate')!
const loginError = document.querySelector<HTMLElement>('#login-error')!
const loginButton = document.querySelector<HTMLButtonElement>('#login')!
const studio = document.querySelector<HTMLElement>('#studio')!
const identity = document.querySelector<HTMLElement>('#player')!
const avatar = document.querySelector<HTMLImageElement>('#avatar')!
const name = document.querySelector<HTMLElement>('#name')!
const video = document.querySelector<HTMLVideoElement>('#video')!
const unmute = document.querySelector<HTMLButtonElement>('#unmute')!
const screen = document.querySelector<HTMLElement>('#screen')!
const caption = document.querySelector<HTMLElement>('#caption')!
const status = document.querySelector<HTMLElement>('#status')!
const chat = document.querySelector<HTMLFormElement>('#chat')!
const error = document.querySelector<HTMLElement>('#error')!
const input = chat.querySelector('input')!
const send = chat.querySelector('button')!

const playerKey = 'live.funloom.player'
const stateKey = 'live.funloom.state'
const externalKey = 'live.funloom.externalUserId'

let socket: WebSocket | null = null
let stopPlayback: (() => void) | null = null
let playingUrl = ''
let live = false
let player: { id: string, nickname: string, avatarUrl: string, chatToken: string } | null = null

function updateComposer() {
  const signedIn = Boolean(player?.chatToken)
  input.disabled = !signedIn
  send.disabled = !signedIn
  input.placeholder = signedIn ? '说点什么' : '请先登录后再发言'
}

function addScreen(event: { nickname?: string, avatarUrl?: string, text: string }) {
  const item = document.createElement('li')
  if (event.avatarUrl) {
    const image = document.createElement('img')
    image.src = event.avatarUrl
    image.alt = ''
    item.append(image)
  }
  const who = document.createElement('strong')
  who.textContent = event.nickname || '玩家'
  const text = document.createElement('span')
  text.textContent = event.text
  item.append(who, text)
  screen.append(item)
  while (screen.children.length > 50) screen.firstElementChild?.remove()
  screen.scrollTop = screen.scrollHeight
}

function play(playbackUrl: string) {
  stopPlayback?.()
  stopPlayback = null
  const playback = playPlatformStream(video, playbackUrl, {
    onPlaying() {
      if (live) status.textContent = ''
    },
  })
  if (!playback.supported) {
    status.textContent = '当前浏览器不能播放平台转发的直播流'
    unmute.hidden = true
    return
  }
  status.textContent = '正在等待画面'
  unmute.hidden = false
  stopPlayback = () => playback.stop()
}

unmute.addEventListener('click', () => {
  video.muted = false
  unmute.hidden = true
  video.play().catch(() => {})
})

function onRoomEvent(event: { type: string, say?: string, nickname?: string, avatarUrl?: string, text?: string, error?: string, reason?: string, status?: string, playbackUrl?: string }) {
  if (event.type === 'speech') caption.textContent = event.say || ''
  if (event.type === 'chat') addScreen({ nickname: event.nickname, avatarUrl: event.avatarUrl, text: event.text || '' })
  if (event.type === 'error') {
    if (event.error === '请先完成登录' && player) {
      sessionStorage.removeItem(playerKey)
      player = null
      identity.hidden = true
      loginButton.hidden = false
      loginButton.disabled = false
      gate.hidden = false
      loginError.textContent = '登录已失效，请重新登录'
      error.textContent = ''
      updateComposer()
      connect()
    } else {
      error.textContent = event.error || ''
    }
  }
  if (event.type === 'session.closed') {
    live = false
    playingUrl = ''
    stopPlayback?.()
    stopPlayback = null
    unmute.hidden = true
    video.muted = true
    status.textContent = closedReason(event.reason)
  }
  if (event.type === 'live.state') {
    live = event.status === 'live' && Boolean(event.playbackUrl)
    if (live && event.playbackUrl && playingUrl !== event.playbackUrl) {
      playingUrl = event.playbackUrl
      play(event.playbackUrl)
    }
    if (!live) {
      playingUrl = ''
      stopPlayback?.()
      stopPlayback = null
      unmute.hidden = true
      video.muted = true
      status.textContent = event.status === 'idle' ? '当前没有直播' : event.status || ''
    }
  }
  updateComposer()
}

function connect() {
  socket?.close()
  socket = openRoomSocket(player, onRoomEvent)
}

function showPlayer(next: { id: string, nickname: string, avatarUrl: string, chatToken: string }) {
  player = next
  gate.hidden = true
  loginButton.hidden = true
  loginError.textContent = ''
  identity.hidden = false
  const label = displayName(player)
  name.textContent = label
  if (player.avatarUrl) {
    avatar.hidden = false
    avatar.src = player.avatarUrl
    avatar.alt = label
  } else {
    avatar.hidden = true
    avatar.removeAttribute('src')
  }
  updateComposer()
  connect()
}

function storedPlayer() {
  try {
    const value = JSON.parse(sessionStorage.getItem(playerKey) || '')
    if (value && typeof value.id === 'string' && typeof value.chatToken === 'string') return value
  } catch {
    /* 没有已保存的登录 */
  }
  return null
}

async function loginConfig() {
  const response = await fetch('/api/funloom/login')
  return response.json()
}

async function finishCallback() {
  const query = new URLSearchParams(location.search)
  if (!query.get('code') && !query.get('error')) return false
  const config = await loginConfig()
  const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
  const funloom = createFunloomBrowserClient({
    appId: config.appId,
    apiBaseUrl: config.apiBaseUrl,
    frontendBaseUrl: config.frontendBaseUrl,
    window,
  })
  const result = funloom.auth.handleCallback(location.href)
  const problem = callbackProblem(result, sessionStorage.getItem(stateKey) || '', sessionStorage.getItem(externalKey) || '')
  sessionStorage.removeItem(stateKey)
  history.replaceState(null, '', '/watch')
  if (problem) {
    loginError.textContent = problem
    return true
  }
  const response = await fetch('/api/funloom/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: result.code, externalUserId: sessionStorage.getItem(externalKey) || '' }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    loginError.textContent = body.error || 'Funloom 登录失败，请重试'
    return true
  }
  sessionStorage.setItem(playerKey, JSON.stringify(body))
  showPlayer(body)
  return true
}

loginButton.addEventListener('click', async () => {
  loginButton.disabled = true
  loginError.textContent = ''
  try {
    const config = await loginConfig()
    if (!config.configured) {
      loginError.textContent = '请先在管理后台填写 Funloom 登录参数'
      return
    }
    const externalUserId = viewerExternalUserId(sessionStorage.getItem(externalKey) || '')
    sessionStorage.setItem(externalKey, externalUserId)
    const state = viewerExternalUserId('').slice('viewer-'.length)
    sessionStorage.setItem(stateKey, state)
    const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
    const funloom = createFunloomBrowserClient({
      appId: config.appId,
      apiBaseUrl: config.apiBaseUrl,
      frontendBaseUrl: config.frontendBaseUrl,
      window,
    })
    funloom.auth.openAuthorize({
      redirectUri: `${location.origin}/watch`,
      state,
      externalUserId,
    })
  } catch (reason) {
    loginError.textContent = reason instanceof Error ? reason.message : 'Funloom 登录失败，请重试'
    loginButton.disabled = false
  }
})

chat.addEventListener('submit', (event) => {
  event.preventDefault()
  const text = String(new FormData(chat).get('text') || '')
  if (!player?.chatToken) {
    error.textContent = '请先登录后再发言'
    return
  }
  if (!socket || socket.readyState !== WebSocket.OPEN) return
  socket.send(JSON.stringify({ type: 'chat', text }))
  chat.reset()
})

window.addEventListener('beforeunload', () => stopPlayback?.())

const returning = await finishCallback().catch((reason) => {
  loginError.textContent = reason instanceof Error ? reason.message : 'Funloom 登录失败，请重试'
  return true
})
if (!returning) {
  const saved = storedPlayer()
  if (saved) showPlayer(saved)
}
if (!socket) connect()
updateComposer()
