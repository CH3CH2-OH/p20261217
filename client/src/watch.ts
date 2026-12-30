import { callbackProblem, displayName, viewerExternalUserId } from './funloom.js'
import { danmakuDetailBox, danmakuDetailCopy, danmakuEntry, danmakuFlyPoint, danmakuPrice, danmakuProgress, danmakuRemain, defaultDanmakuCopy, mineCanDelete, mineCardCopy, minePage, mineStillVisible, tierChoiceCopy, tierDurationCopy } from './danmakuOrder.js'
import { diamondLabel, giftCaption } from './giftCopy.js'
import { kkAmount } from './kkAmount.js'
import { openRoomSocket } from './room.js'
import { createChatKey } from './chatKey.js'
import { reportedLine } from './reportCopy.js'
import { muteNotice } from './muteCopy.js'
import { closedReason, watchStream } from './whep.js'
import { bindLiveMuteButton, closeLiveSound, liveSoundNeedsTap, openLiveSound, unlockLiveSound } from './liveSound.js'
import { createHostSpeechSync } from './hostSpeechSync.js'
import { watchReturnUrl } from './watchReturn.js'
type PlatformPlayback = { supported?: boolean, play: () => void, stop: () => void }
let streamPlayer: Promise<{ playPlatformStream: (video: HTMLVideoElement, url: string, options?: Record<string, unknown>) => PlatformPlayback }> | null = null
function loadStreamPlayer() {
  streamPlayer ??= import('./livePlayer.js').then((mod) => ({ playPlatformStream: mod.playPlatformStream }))
  return streamPlayer
}

const gate = document.querySelector<HTMLElement>('#gate')!
const loginError = document.querySelector<HTMLElement>('#login-error')!
const loginDialog = document.querySelector<HTMLElement>('#login-dialog')!
const lobbyBack = document.querySelector<HTMLButtonElement>('#lobby-back')!
const roomBack = document.querySelector<HTMLButtonElement>('#room-back')!
const loginDialogError = document.querySelector<HTMLElement>('#login-dialog-error')!
const loginGo = document.querySelector<HTMLButtonElement>('#login-go')!
const kickDialog = document.querySelector<HTMLElement>('#kick-dialog')!
const kickTitle = document.querySelector<HTMLElement>('#kick-title')!
const kickOk = document.querySelector<HTMLButtonElement>('#kick-ok')!
const composer = document.querySelector<HTMLElement>('.composer')!
const studio = document.querySelector<HTMLElement>('#studio')!
const identity = document.querySelector<HTMLElement>('#player')!
const avatar = document.querySelector<HTMLImageElement>('#avatar')!
const name = document.querySelector<HTMLElement>('#name')!
const stage = document.querySelector<HTMLElement>('#stage')!
const video = document.querySelector<HTMLVideoElement>('#video')!
const liveLoading = document.querySelector<HTMLElement>('#live-loading')!
const livePlay = document.querySelector<HTMLButtonElement>('#live-play')!
const liveMute = document.querySelector<HTMLButtonElement>('#live-mute')!
let livePlayback: PlatformPlayback | null = null
let startedByTap = false
const soundUnlock = unlockLiveSound(video, document)
const lobby = document.querySelector<HTMLElement>('#lobby')!
const nextStart = document.querySelector<HTMLElement>('#next-start')!
const statViewers = document.querySelector<HTMLElement>('#stat-viewers')!
const statChats = document.querySelector<HTMLElement>('#stat-chats')!
const statDuration = document.querySelector<HTMLElement>('#stat-duration')!
const recordLine = document.querySelector<HTMLElement>('#record-line')!
const records = document.querySelector<HTMLElement>('#records')!
const recordsEmpty = document.querySelector<HTMLElement>('#records-empty')!
const replay = document.querySelector<HTMLElement>('#replay')!
const replayEmpty = document.querySelector<HTMLElement>('#replay-empty')!
const replayList = document.querySelector<HTMLElement>('#replay-list')!
const replayPlayer = document.querySelector<HTMLElement>('#replay-player')!
const replayExit = document.querySelector<HTMLButtonElement>('#replay-exit')!
const replayPause = document.querySelector<HTMLButtonElement>('#replay-pause')!
const replaySeek = document.querySelector<HTMLInputElement>('#replay-seek')!
const replayTime = document.querySelector<HTMLElement>('#replay-time')!
const replayPlayerStage = document.querySelector<HTMLElement>('#replay-player-stage')!
let stopReplays: Array<() => void> = []
let activeReplayVideo: HTMLVideoElement | null = null
let activeReplayHome: HTMLElement | null = null
let activeReplayPlay: HTMLButtonElement | null = null
let activeReplayPlayClip: (() => void) | null = null
let replaySeeking = false
const audience = document.querySelector<HTMLButtonElement>('#audience')!
const audienceFaces = document.querySelector<HTMLElement>('#audience-faces')!
const audienceCount = document.querySelector<HTMLElement>('#audience-count')!
const audienceList = document.querySelector<HTMLElement>('#audience-list')!
const audienceItems = document.querySelector<HTMLElement>('#audience-items')!

function viewerFace(viewer: { nickname?: string, avatarUrl?: string }) {
  const label = viewer.nickname || '游客'
  if (viewer.avatarUrl) {
    const image = document.createElement('img')
    image.src = viewer.avatarUrl
    image.alt = ''
    return image
  }
  const mark = document.createElement('span')
  mark.className = 'face'
  mark.textContent = label.slice(0, 1)
  return mark
}

type AudienceViewer = { playerId?: string, nickname?: string, avatarUrl?: string, contribution?: number }
let audienceViewers: AudienceViewer[] = []
let audienceSort: 'board' | 'kk' = 'board'

function kkLabel(amount: number) {
  return `${amount} KK 币`
}

function rankedViewers(viewers: AudienceViewer[]) {
  return [...viewers].sort((left, right) => (right.contribution || 0) - (left.contribution || 0))
}

function renderAudienceList() {
  const ranked = rankedViewers(audienceViewers)
  audienceItems.replaceChildren(...ranked.map((viewer, index) => {
    const item = document.createElement('li')
    const rank = document.createElement('span')
    rank.className = `audience-rank rank-${index + 1}`
    rank.textContent = String(index + 1)
    const name = document.createElement('span')
    name.className = 'audience-name'
    name.textContent = viewer.nickname || '游客'
    const amount = document.createElement('span')
    amount.className = 'audience-amount'
    amount.textContent = kkLabel(viewer.contribution || 0)
    item.append(rank, viewerFace(viewer), name, amount)
    return item
  }))
  const mine = player?.id ? ranked.find((viewer) => viewer.playerId === player?.id) : undefined
  const rankNumber = mine ? ranked.indexOf(mine) + 1 : 0
  const selfRank = document.querySelector<HTMLElement>('#audience-self-rank')!
  const selfFace = document.querySelector<HTMLElement>('#audience-self-face')!
  const selfTitle = document.querySelector<HTMLElement>('#audience-self-title')!
  const selfAmount = document.querySelector<HTMLElement>('#audience-self-amount')!
  selfRank.textContent = rankNumber ? String(rankNumber) : ''
  selfRank.className = `audience-rank rank-${rankNumber || 'none'}`
  selfFace.replaceChildren(viewerFace(mine || { nickname: player?.nickname || '我', avatarUrl: player?.avatarUrl }))
  selfTitle.textContent = rankNumber ? `你 · 本场第 ${rankNumber} 名` : '未上榜'
  selfAmount.textContent = kkLabel(mine?.contribution || 0)
}

function showAudience(event: { count?: number, viewers?: AudienceViewer[] }) {
  const viewers = event.viewers || []
  audienceViewers = viewers
  audience.hidden = false
  audienceCount.textContent = `${event.count ?? viewers.length}人`
  audienceFaces.replaceChildren(...viewers.slice(0, 3).map(viewerFace))
  renderAudienceList()
}

function setAudienceOpen(open: boolean) {
  audienceList.hidden = !open
  audience.setAttribute('aria-expanded', open ? 'true' : 'false')
}

audience.addEventListener('click', (event) => {
  event.stopPropagation()
  setAudienceOpen(audienceList.hidden)
})
document.querySelector<HTMLButtonElement>('#audience-close')!.addEventListener('click', (event) => {
  event.stopPropagation()
  setAudienceOpen(false)
})
for (const [id, mode] of [['audience-sort-board', 'board'], ['audience-sort-kk', 'kk']] as const) {
  document.querySelector<HTMLButtonElement>(`#${id}`)!.addEventListener('click', (event) => {
    event.stopPropagation()
    audienceSort = mode
    document.querySelector('#audience-sort-board')!.setAttribute('aria-pressed', mode === 'board' ? 'true' : 'false')
    document.querySelector('#audience-sort-kk')!.setAttribute('aria-pressed', mode === 'kk' ? 'true' : 'false')
    renderAudienceList()
  })
}
audienceList.addEventListener('click', (event) => event.stopPropagation())

stage.addEventListener('click', (event) => {
  setAudienceOpen(false)
  if (!(event.target as Element).closest('#sc, #sc-sheet')) setScOpen(false)
  if (!(event.target as Element).closest('#tier-sheet, #send, #change-tier')) setTierOpen(false)
  if (!(event.target as Element).closest('#screen, #report-chip, #report-sheet')) hideReportChip()
  if ((event.target as Element).closest('button, .audience-list, #sc-sheet, #tier-sheet, #report-sheet, input, form, .dock, .room-bar')) return
  event.preventDefault()
  const bounds = stage.getBoundingClientRect()
  const heart = document.createElement('span')
  heart.className = 'heart-pop'
  heart.textContent = '❤'
  heart.setAttribute('aria-hidden', 'true')
  heart.style.left = `${event.clientX - bounds.left}px`
  heart.style.top = `${event.clientY - bounds.top}px`
  stage.append(heart)
  heart.addEventListener('animationend', () => heart.remove())
})

const screen = document.querySelector<HTMLElement>('#screen')!
const screenList = document.querySelector<HTMLElement>('#screen-list')!
const reportChip = document.querySelector<HTMLButtonElement>('#report-chip')!
const reportSheet = document.querySelector<HTMLElement>('#report-sheet')!
const reportTarget = document.querySelector<HTMLElement>('#report-target')!
const reportReason = document.querySelector<HTMLTextAreaElement>('#report-reason')!
const reportError = document.querySelector<HTMLElement>('#report-error')!
const reportSubmit = document.querySelector<HTMLButtonElement>('#report-submit')!
const reportToast = document.querySelector<HTMLElement>('#report-toast')!
const watchToast = document.querySelector<HTMLElement>('#watch-toast')!
let reportLine: HTMLElement | null = null
let reporting: { id: string, nickname: string, text: string } | null = null
let reportToastTimer = 0
let watchToastTimer = 0
let watchToastLeaveTimer = 0
const watchToastQueue: string[] = []
let watchToastBusy = false
const danmakuTrack = document.querySelector<HTMLElement>('#danmaku-track')!
const danmakuDetail = document.querySelector<HTMLElement>('#danmaku-detail')!
const danmakuDetailMeta = document.querySelector<HTMLElement>('#danmaku-detail-meta')!
const danmakuDetailText = document.querySelector<HTMLElement>('#danmaku-detail-text')!
const danmakuSc = document.querySelector<HTMLButtonElement>('#danmaku-sc')!
const caption = document.querySelector<HTMLElement>('#caption')!
const captionContext = document.querySelector<HTMLElement>('#caption-context')!
const captionHost = document.querySelector<HTMLElement>('#caption-host')!
const captionBody = document.querySelector<HTMLElement>('#caption-body')!
const hostSpeech = createHostSpeechSync({ video: () => video })
const status = document.querySelector<HTMLElement>('#status')!
const walletRow = document.querySelector<HTMLElement>('#wallet')!
const balance = document.querySelector<HTMLElement>('#balance')!
const recharge = document.querySelector<HTMLButtonElement>('#recharge')!
const giftsStatus = document.querySelector<HTMLElement>('#gifts-status')!
let giftLane = 0

function floatGift(symbol: string) {
  const lane = giftLane % 3
  giftLane += 1
  const gift = document.createElement('span')
  gift.className = 'gift-float'
  gift.textContent = symbol
  gift.setAttribute('aria-hidden', 'true')
  gift.style.right = `${16 + lane * 36}px`
  gift.style.animationDelay = `${lane * 0.18}s`
  const travel = Math.max(140, stage.clientHeight - 88)
  gift.style.setProperty('--gift-rise', `-${travel}px`)
  stage.append(gift)
  gift.addEventListener('animationend', () => gift.remove())
}

async function refreshWallet() {
  if (!player?.chatToken) {
    walletRow.hidden = true
    return
  }
  const response = await fetch('/api/funloom/wallet', { headers: { 'x-chat-token': player.chatToken } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 401) {
      showGuest()
      openLoginDialog()
      return
    }
    if (body.error === 'Funloom 请求失败，请重试') {
      showFunloomRetry()
      return
    }
    error.textContent = body.error || '余额暂时无法读取'
    return
  }
  walletRow.hidden = false
  balance.textContent = body.currency && body.currency !== 'diamonds' ? `${body.balance} ${body.currency}` : diamondLabel(body.balance)
}

recharge.addEventListener('click', async () => {
  if (!player?.chatToken) {
    error.textContent = '请先登录'
    return
  }
  recharge.disabled = true
  try {
    const response = await fetch('/api/funloom/recharge', {
      method: 'POST',
      headers: { 'x-chat-token': player.chatToken },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || '充值暂时无法开始')
    const config = await loginConfig()
    const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
    const funloom = createFunloomBrowserClient({
      appId: config.appId,
      apiBaseUrl: config.apiBaseUrl,
      frontendBaseUrl: config.frontendBaseUrl,
      window,
    })
    funloom.recharge.openCheckoutUrl(body.checkoutUrl)
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : '充值暂时无法开始'
    if (message === 'Funloom 请求失败，请重试') showFunloomRetry()
    else error.textContent = message
    recharge.disabled = false
  }
})

const chat = document.querySelector<HTMLFormElement>('#chat')!
const error = document.querySelector<HTMLElement>('#error')!
const input = chat.querySelector('input')!
const send = document.querySelector<HTMLButtonElement>('#send')!
const changeTier = document.querySelector<HTMLButtonElement>('#change-tier')!
const tierPicked = document.querySelector<HTMLElement>('#tier-picked')!
const sendPrice = document.querySelector<HTMLElement>('#send-price')!
const chargeConfirm = document.querySelector<HTMLElement>('#charge-confirm')!
const chargeTitle = document.querySelector<HTMLElement>('#charge-title')!
const chargeDetail = document.querySelector<HTMLElement>('#charge-detail')!
const chargeSkip = document.querySelector<HTMLInputElement>('#charge-skip')!
const scButton = document.querySelector<HTMLButtonElement>('#sc')!
const scSheet = document.querySelector<HTMLElement>('#sc-sheet')!
const tierSheet = document.querySelector<HTMLElement>('#tier-sheet')!
const tierGrid = document.querySelector<HTMLElement>('#tier-grid')!
const tierEmpty = document.querySelector<HTMLElement>('#tier-empty')!
const tierSummary = document.querySelector<HTMLElement>('#tier-summary')!
const tierDefaultToast = document.querySelector<HTMLElement>('#tier-default-toast')!
let tierDefaultToastTimer = 0

const playerKey = 'live.funloom.player'
const guestKey = 'live.watch.guest'
const stateKey = 'live.funloom.state'
const externalKey = 'live.funloom.externalUserId'

let socket: { readyState: number, send: (data: string) => 'sent' | 'queued', close: () => void } | null = null
let queuedSend = false
let stopPlayback: (() => void) | null = null
let playingUrl = ''
let stopWhep: (() => void) | null = null
let playingWhepUrl = ''
let live = false
let player: { id: string, nickname: string, avatarUrl: string, chatToken: string, appId?: string } | null = null
let tierChosen = false
let sending = false
let outgoing: { text: string, danmaku: { tier: string, seconds: number, name: string, price: number } } | null = null
let tiers: { itemId: string, name: string, exchangePrice: number, seconds: number }[] = []
let selectedTierId = ''
let skipChargeConfirm = false
let muteUntil = 0
let defaultDanmakuId = ''

function selectedTier() {
  return tiers.find((item) => item.itemId === selectedTierId) || null
}

function mutedNow() {
  return muteUntil > Date.now()
}

function mutePrompt() {
  return muteNotice(Math.max(0, muteUntil - Date.now()))
}

function showMutePrompt() {
  error.textContent = mutePrompt()
}

async function refreshMute() {
  if (!player?.chatToken) {
    muteUntil = 0
    return
  }
  try {
    const response = await fetch('/api/mute', { headers: { 'x-chat-token': player.chatToken } })
    const body = await response.json().catch(() => ({}))
    muteUntil = body.muted && Number(body.until) ? Number(body.until) : 0
  } catch {
    /* 保留上一次禁言状态 */
  }
}

function blockIfMuted() {
  if (!mutedNow()) return false
  if (input.value) input.value = ''
  setTierOpen(false)
  showMutePrompt()
  syncSendLabel()
  return true
}

async function guardMuted() {
  await refreshMute()
  updateComposer()
  return blockIfMuted()
}

function syncSendLabel() {
  const hasText = Boolean(input.value.trim())
  send.textContent = tierChosen ? '发送' : '选档'
  send.disabled = sending || (!mutedNow() && tierChosen && !hasText)
  const item = tierChosen ? selectedTier() : null
  if (!item) {
    tierPicked.hidden = true
    sendPrice.hidden = true
    delete chat.dataset.tier
    return
  }
  const copy = tierChoiceCopy({ tone: tierTone(item.name), price: item.exchangePrice })
  changeTier.textContent = copy.chip
  sendPrice.textContent = copy.price
  tierPicked.hidden = false
  sendPrice.hidden = false
  chat.dataset.tier = tierTone(item.name)
}

function tierTone(name: string) {
  if (name.includes('蓝')) return 'blue'
  if (name.includes('绿')) return 'green'
  if (name.includes('黄')) return 'yellow'
  if (name.includes('红')) return 'red'
  return 'plain'
}

function tierSummaryText(item: { name: string, exchangePrice: number }) {
  return `${item.name} · ${diamondLabel(item.exchangePrice)}`
}

function showWatchToast(message: string) {
  if (!message) return
  watchToastQueue.push(message)
  if (!watchToastBusy) pumpWatchToast()
}

function showFunloomRetry() {
  error.textContent = ''
  showWatchToast('Funloom 请求失败，请重试')
}

function pumpWatchToast() {
  const message = watchToastQueue.shift()
  if (!message) {
    watchToastBusy = false
    return
  }
  watchToastBusy = true
  watchToast.textContent = message
  watchToast.hidden = false
  watchToast.classList.remove('is-leaving')
  window.clearTimeout(watchToastTimer)
  window.clearTimeout(watchToastLeaveTimer)
  watchToastTimer = window.setTimeout(() => {
    watchToast.classList.add('is-leaving')
    watchToastLeaveTimer = window.setTimeout(() => {
      watchToast.hidden = true
      watchToast.classList.remove('is-leaving')
      pumpWatchToast()
    }, 240)
  }, 1500)
}

function showTierDefaultToast(item: { name: string, exchangePrice: number }) {
  showWatchToast(defaultDanmakuCopy({ name: item.name, price: item.exchangePrice }))
}

function applyDefaultDanmaku() {
  if (!player?.chatToken) return false
  if (tierChosen && selectedTier()) return true
  const item = tiers.find((entry) => entry.itemId === defaultDanmakuId)
  if (!item) return false
  selectedTierId = item.itemId
  tierChosen = true
  syncSendLabel()
  return true
}

function releaseChosenTier() {
  tierChosen = false
  if (!applyDefaultDanmaku()) syncSendLabel()
}

async function loadDefaultDanmaku() {
  if (!player?.chatToken) {
    defaultDanmakuId = ''
    return
  }
  try {
    const response = await fetch('/api/danmaku-default', { headers: { 'x-chat-token': player.chatToken } })
    const body = await response.json().catch(() => ({}))
    defaultDanmakuId = response.ok && typeof body.itemId === 'string' ? body.itemId : ''
  } catch {
    /* 保留上一次默认档位 */
  }
}

async function saveDefaultDanmaku(itemId: string) {
  defaultDanmakuId = itemId
  if (!player?.chatToken) return
  try {
    const response = await fetch('/api/danmaku-default', {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-chat-token': player.chatToken },
      body: JSON.stringify({ itemId }),
    })
    const body = await response.json().catch(() => ({}))
    if (response.ok && typeof body.itemId === 'string') defaultDanmakuId = body.itemId
  } catch {
    /* 本次仍按刚选的默认档位发送 */
  }
}

async function syncDefaultDanmaku() {
  await loadDefaultDanmaku()
  applyDefaultDanmaku()
  if (!tierSheet.hidden) renderTiers()
}

function renderTiers() {
  const selected = tiers.find((item) => item.itemId === selectedTierId) || tiers[0]
  selectedTierId = selected?.itemId || ''
  if (!selected) tierChosen = false
  tierSummary.textContent = selected ? tierSummaryText(selected) : ''
  tierEmpty.hidden = tiers.length > 0
  const defaultId = defaultDanmakuId
  tierGrid.replaceChildren()
  for (const item of tiers) {
    const card = document.createElement('div')
    card.className = 'tier-card'
    card.dataset.tier = tierTone(item.name)
    card.dataset.itemId = item.itemId
    card.dataset.summary = tierSummaryText(item)
    card.setAttribute('role', 'button')
    card.tabIndex = 0
    if (item.itemId === selectedTierId) card.classList.add('is-selected')
    const body = document.createElement('span')
    body.className = 'tier-card-body'
    const heading = document.createElement('span')
    heading.className = 'tier-card-title'
    const title = document.createElement('strong')
    title.textContent = item.name
    const mark = document.createElement('span')
    mark.className = 'tier-mark'
    mark.textContent = '✓'
    heading.append(title, mark)
    const price = document.createElement('span')
    price.textContent = diamondLabel(item.exchangePrice)
    const duration = document.createElement('span')
    duration.className = 'tier-meta'
    duration.textContent = tierDurationCopy(item.seconds)
    body.append(heading, price, duration)
    const label = document.createElement('label')
    label.className = 'tier-default'
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.dataset.itemId = item.itemId
    box.checked = item.itemId === defaultId
    label.append(box, document.createTextNode('默认'))
    card.append(body, label)
    tierGrid.append(card)
  }
  syncSendLabel()
}

async function loadTiers() {
  tierEmpty.hidden = true
  try {
    const response = await fetch('/api/products')
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || '弹幕暂时无法加载')
    tiers = Array.isArray(body.items) ? body.items : []
    if (selectedTierId && !tiers.some((item) => item.itemId === selectedTierId)) selectedTierId = ''
    tierEmpty.textContent = '还没有启用的弹幕'
    renderTiers()
    applyDefaultDanmaku()
    if (player?.chatToken) void syncDefaultDanmaku()
  } catch (reason) {
    tiers = []
    renderTiers()
    tierEmpty.hidden = false
    tierEmpty.textContent = reason instanceof Error ? reason.message : '弹幕暂时无法加载'
  }
}

function updateComposer() {
  const signedIn = Boolean(player?.chatToken)
  input.disabled = !signedIn
  input.readOnly = signedIn && mutedNow()
  input.placeholder = !signedIn ? '请先登录后再发言' : mutedNow() ? '禁止发言' : '说点什么…'
  syncSendLabel()
}

function setScOpen(open: boolean) {
  scSheet.hidden = !open
  scButton.setAttribute('aria-expanded', open ? 'true' : 'false')
  closeMineSwipe()
  if (open) {
    minePageIndex = 0
    renderMine()
  }
}

function setTierOpen(open: boolean) {
  tierSheet.hidden = !open
}

function chosenDanmaku() {
  if (!tierChosen) return { tier: '', seconds: 0, name: '', price: 0 }
  const item = tiers.find((entry) => entry.itemId === selectedTierId)
  const tone = item ? tierTone(item.name) : ''
  const seconds = item && Number.isInteger(item.seconds) ? item.seconds : 0
  return {
    tier: tone === 'plain' ? '' : tone,
    seconds,
    name: item?.name || '',
    price: item?.exchangePrice || 0,
  }
}

type MineDanmaku = {
  id: string
  tier: 'blue' | 'green' | 'yellow' | 'red' | 'plain'
  name: string
  text: string
  seconds: number
  price: number
  sentAt: number
  status: 'waiting' | 'replying' | 'replied' | 'returned'
}
const mineList = document.querySelector<HTMLElement>('#mine-list')!
const mineEmpty = document.querySelector<HTMLElement>('#mine-empty')!
const minePager = document.querySelector<HTMLElement>('#mine-pager')!
const minePrev = document.querySelector<HTMLButtonElement>('#mine-prev')!
const mineNext = document.querySelector<HTMLButtonElement>('#mine-next')!
const minePageLabel = document.querySelector<HTMLElement>('#mine-page')!
const mines: MineDanmaku[] = []
let minePageIndex = 0
const mineDeleteWidth = 72
let openMineKey = ''
let mineDrag: { row: HTMLElement, card: HTMLElement, startX: number, startY: number, origin: number, offset: number, pointerId: number, locked: boolean } | null = null

function mineKey(item: MineDanmaku) {
  return item.id || `${item.sentAt}:${item.text}`
}

function closeMineSwipe() {
  const row = mineList.querySelector<HTMLElement>('.mine-swipe.is-open, .mine-swipe.is-dragging')
  row?.classList.remove('is-open', 'is-dragging')
  row?.querySelector<HTMLElement>('.mine-card')?.style.removeProperty('transform')
  openMineKey = ''
}

function renderMine(now = Date.now()) {
  for (let index = mines.length - 1; index >= 0; index -= 1) {
    if (!mineStillVisible(mines[index], now)) mines.splice(index, 1)
  }
  const view = minePage(mines, minePageIndex)
  minePageIndex = view.page
  mineList.replaceChildren()
  mineEmpty.hidden = mines.length > 0
  minePager.hidden = view.pages <= 1
  minePrev.disabled = view.page <= 0
  mineNext.disabled = view.page >= view.pages - 1
  minePageLabel.textContent = `${view.page + 1}/${view.pages}`
  for (const item of view.items) {
    const copy = mineCardCopy(item, now)
    const card = document.createElement('article')
    card.className = 'mine-card'
    card.dataset.tier = item.tier
    const heading = document.createElement('p')
    heading.textContent = copy.meta
    const body = document.createElement('p')
    body.textContent = copy.text
    card.append(heading, body)
    if (!mineCanDelete(item)) {
      mineList.append(card)
      continue
    }
    const row = document.createElement('div')
    row.className = 'mine-swipe'
    row.dataset.key = mineKey(item)
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'mine-delete'
    remove.textContent = '删除'
    row.append(remove, card)
    if (openMineKey && openMineKey === row.dataset.key) {
      row.classList.add('is-open')
      card.style.transform = `translateX(-${mineDeleteWidth}px)`
    }
    mineList.append(row)
  }
}

function deleteMine(key: string) {
  const index = mines.findIndex((item) => mineKey(item) === key && mineCanDelete(item))
  if (index < 0) return
  mines.splice(index, 1)
  if (openMineKey === key) openMineKey = ''
  saveMines()
  renderMine()
}

function mineStoreKey() {
  return player?.id ? `live.mine.${player.id}` : ''
}

function saveMines() {
  const key = mineStoreKey()
  if (!key) return
  localStorage.setItem(key, JSON.stringify(mines))
}

function loadMines() {
  const key = mineStoreKey()
  mines.splice(0, mines.length)
  if (!key) return
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(saved)) mines.push(...saved)
  } catch {
    mines.splice(0, mines.length)
  }
}

function rememberMine(danmaku: { id?: string, tier: string, seconds: number, name: string, price: number, status?: MineDanmaku['status'] }, text: string, sentAt = Date.now()) {
  const id = danmaku.id || ''
  if (id && mines.some((item) => item.id === id)) return
  const tier = danmaku.tier === 'blue' || danmaku.tier === 'green' || danmaku.tier === 'yellow' || danmaku.tier === 'red'
    ? danmaku.tier
    : 'plain'
  mines.unshift({
    id,
    tier,
    name: danmaku.name || (tier === 'plain' ? '普通弹幕' : 'SC'),
    text,
    seconds: danmaku.seconds,
    price: danmaku.price,
    sentAt: Number.isFinite(sentAt) ? sentAt : Date.now(),
    status: danmaku.status === 'returned' || danmaku.status === 'replied' || danmaku.status === 'replying' ? danmaku.status : 'waiting',
  })
  minePageIndex = 0
  saveMines()
  renderMine()
}

function noteReply(text: string, id = '') {
  const mine = mines.find((item) => item.status === 'waiting' && ((id && item.id === id) || item.text === text))
  if (!mine) return
  mine.status = 'replying'
  saveMines()
  renderMine()
}

function finishReply() {
  for (const mine of mines) {
    if (mine.status === 'replying') mine.status = 'replied'
  }
  saveMines()
  renderMine()
}

function returnNotice(reason: string, price: number) {
  const amount = Number.isFinite(price) ? price : 0
  if (reason === 'ended') return `直播已结束，你的 SC 未完成回复，${amount} KK 币将退回你的账户`
  return `你的 SC 已超过置顶时限并被移除，花费的 ${amount} KK 币将退回你的账户`
}

function returnMine(id = '', reason = 'timeout', price?: number) {
  for (const item of mines) {
    if (id && item.id !== id) continue
    if (item.tier === 'plain') continue
    if (item.status === 'replied' || item.status === 'returned') continue
    item.status = 'returned'
    if (id) showWatchToast(returnNotice(reason, price ?? item.price))
  }
  saveMines()
  renderMine()
}

function mergeMineResults(items: { id?: string, tier?: string, text?: string, seconds?: number, price?: number, sentAt?: number, status?: MineDanmaku['status'] }[]) {
  for (const item of items || []) {
    if (!item?.id) continue
    const mine = mines.find((entry) => entry.id === item.id)
    if (!mine) {
      rememberMine({
        id: item.id,
        tier: item.tier || '',
        seconds: Number.isInteger(item.seconds) ? item.seconds : 0,
        name: '',
        price: kkAmount(item.price) ?? 0,
        status: item.status,
      }, item.text || '', Number(item.sentAt))
      continue
    }
    if (item.status === 'returned' || item.status === 'replied') mine.status = item.status
  }
  saveMines()
  renderMine()
}

function showBalance(amount: number, currency = 'diamonds') {
  walletRow.hidden = false
  balance.textContent = currency && currency !== 'diamonds' ? `${amount} ${currency}` : diamondLabel(amount)
}

function trackContentLeft(chip: HTMLElement) {
  const track = danmakuTrack.getBoundingClientRect()
  const rect = chip.getBoundingClientRect()
  return rect.left - track.left + danmakuTrack.scrollLeft
}

function openScrollRoom(target: number) {
  const max = Math.max(0, danmakuTrack.scrollWidth - danmakuTrack.clientWidth)
  if (target <= max) return
  const padding = parseFloat(getComputedStyle(danmakuTrack).paddingRight) || 0
  danmakuTrack.style.paddingRight = `${padding + target - max}px`
}

function waitForScroll(target: number) {
  const max = Math.max(0, danmakuTrack.scrollWidth - danmakuTrack.clientWidth)
  const left = Math.min(Math.max(0, target), max)
  if (Math.abs(danmakuTrack.scrollLeft - left) < 1) return Promise.resolve()
  return new Promise<void>((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      danmakuTrack.removeEventListener('scrollend', finish)
      resolve()
    }
    danmakuTrack.addEventListener('scrollend', finish)
    danmakuTrack.scrollTo({ left, behavior: 'smooth' })
    window.setTimeout(finish, 700)
  })
}

let danmakuQueue = Promise.resolve()
let openChip: HTMLElement | null = null

function paintDanmaku(chip: HTMLElement, now = Date.now()) {
  const seconds = Number(chip.dataset.seconds)
  const sent = Number(chip.dataset.sent)
  const progress = danmakuProgress(Number.isInteger(seconds) ? seconds : 0, Number.isFinite(sent) ? sent : now, now)
  chip.style.setProperty('--p', String(progress))
}

function paintOpenDanmaku(now = Date.now()) {
  if (!openChip?.isConnected) {
    if (openChip) closeDanmaku()
    return
  }
  const copy = danmakuDetailCopy({
    tier: openChip.dataset.tier || '',
    nickname: openChip.dataset.nickname || '',
    text: openChip.dataset.text || '',
    seconds: Number(openChip.dataset.seconds),
    sentAt: Number(openChip.dataset.sent),
    now,
  })
  danmakuDetailMeta.textContent = copy.meta
  danmakuDetailText.textContent = copy.text
  const dock = danmakuDetail.offsetParent as HTMLElement | null
  if (!dock) return
  const dockRect = dock.getBoundingClientRect()
  const screenRect = screen.getBoundingClientRect()
  const message = screenList.querySelector('li')
  const messageLeft = message ? message.getBoundingClientRect().left : screenRect.left
  const box = danmakuDetailBox({
    dockLeft: dockRect.left,
    messageLeft,
    screenTop: screenRect.top,
    dockTop: dockRect.top,
  })
  danmakuDetail.style.left = `${box.left}px`
  danmakuDetail.style.right = `${box.right}px`
  danmakuDetail.style.top = `${box.top}px`
}

function closeDanmaku() {
  openChip?.classList.remove('is-open')
  openChip?.setAttribute('aria-expanded', 'false')
  openChip = null
  danmakuDetail.hidden = true
}

function toggleDanmaku(chip: HTMLElement) {
  if (openChip === chip) {
    closeDanmaku()
    return
  }
  openChip?.classList.remove('is-open')
  openChip?.setAttribute('aria-expanded', 'false')
  openChip = chip
  chip.classList.add('is-open')
  chip.setAttribute('aria-expanded', 'true')
  danmakuDetail.hidden = false
  danmakuDetail.dataset.tier = chip.dataset.tier || ''
  paintOpenDanmaku()
}

screenList.addEventListener('click', (event) => {
  const chip = (event.target as Element).closest('#report-chip')
  if (chip) {
    event.stopPropagation()
    openReportSheet()
    return
  }
  const line = (event.target as Element).closest<HTMLElement>('li')
  if (!line || line.dataset.kind === 'gift' || line.dataset.from === 'character') {
    hideReportChip()
    return
  }
  if (reportLine === line) {
    hideReportChip()
    return
  }
  hideReportChip()
  reportLine = line
  line.classList.add('is-reporting')
  line.append(reportChip)
  reportChip.hidden = false
})
reportChip.addEventListener('click', (event) => {
  event.stopPropagation()
  openReportSheet()
})
document.querySelector('#report-close')!.addEventListener('click', () => closeReportSheet())
reportSheet.addEventListener('click', (event) => event.stopPropagation())
reportSubmit.addEventListener('click', () => { submitReport().catch(() => {}) })

danmakuTrack.addEventListener('click', (event) => {
  const chip = (event.target as Element).closest<HTMLElement>('.danmaku-chip')
  if (!chip || chip.classList.contains('is-waiting')) return
  toggleDanmaku(chip)
})
danmakuTrack.addEventListener('scroll', () => { if (openChip) paintOpenDanmaku() })
window.setInterval(() => {
  const now = Date.now()
  for (const chip of danmakuTrack.querySelectorAll<HTMLElement>('.danmaku-chip')) paintDanmaku(chip, now)
  if (openChip) paintOpenDanmaku(now)
}, 250)

const danmakuIds = new Set<string>()

function addDanmaku(event: { id?: string, nickname?: string, avatarUrl?: string, text?: string, tier?: string, seconds?: number, price?: number, sentAt?: number, from?: string }, source?: HTMLElement) {
  if (event.from === 'character') return
  if (event.tier !== 'blue' && event.tier !== 'green' && event.tier !== 'yellow' && event.tier !== 'red') return
  if (event.id && (danmakuIds.has(event.id) || danmakuTrack.querySelector(`[data-id="${CSS.escape(event.id)}"]`))) return
  if (event.id) danmakuIds.add(event.id)
  const sentAt = Number.isFinite(event.sentAt) ? Number(event.sentAt) : Date.now()
  const stay = Number.isInteger(event.seconds) ? event.seconds : 0
  if (danmakuRemain(stay, sentAt, Date.now()) === 0) return
  const chip = document.createElement('button')
  chip.type = 'button'
  chip.className = 'danmaku-chip is-waiting is-squeezing'
  chip.dataset.tier = event.tier
  chip.setAttribute('aria-expanded', 'false')
  const catalogPrices = tiers.filter((item) => tierTone(item.name) === event.tier).map((item) => item.exchangePrice)
  const price = danmakuPrice(event.price, catalogPrices)
  chip.dataset.price = String(price)
  chip.dataset.nickname = event.nickname || '观众'
  chip.dataset.text = event.text || ''
  chip.dataset.seconds = String(Number.isInteger(event.seconds) ? event.seconds : 0)
  if (event.id) chip.dataset.id = event.id
  const face = document.createElement('span')
  face.className = 'danmaku-face'
  if (event.avatarUrl) {
    const image = document.createElement('img')
    image.src = event.avatarUrl
    image.alt = ''
    face.append(image)
  } else {
    face.textContent = (event.nickname || '观').slice(0, 1)
  }
  chip.append(face)
  chip.setAttribute('aria-label', `${chip.dataset.nickname} ${chip.dataset.text}`.trim())
  danmakuQueue = danmakuQueue.then(async () => {
    await setDanmakuRowOpen(true)
    const chips = [...danmakuTrack.children] as HTMLElement[]
    const boxes = chips.map((item) => ({ left: trackContentLeft(item), width: item.getBoundingClientRect().width }))
    const gap = boxes.length > 1 ? Math.max(0, boxes[1].left - boxes[0].left - boxes[0].width) : 8
    const plan = danmakuEntry({
      prices: chips.map((item) => Number(item.dataset.price) || 0),
      price,
      boxes,
      scrollLeft: danmakuTrack.scrollLeft,
      clientWidth: danmakuTrack.clientWidth,
      maxScroll: Math.max(0, danmakuTrack.scrollWidth - danmakuTrack.clientWidth),
      gap,
      chipWidth: boxes[0]?.width || 36,
    })
    if (plan.openCenter && plan.scrollLeft != null) openScrollRoom(plan.scrollLeft)
    else danmakuTrack.style.paddingRight = ''
    if (plan.scrollLeft != null) await waitForScroll(plan.scrollLeft)
    danmakuTrack.insertBefore(chip, danmakuTrack.children[plan.slot] || null)
    while (danmakuTrack.children.length > 20) danmakuTrack.lastElementChild?.remove()
    if (!chip.isConnected) return
    keepChipInView(chip)
    chip.dataset.sent = String(sentAt)
    paintDanmaku(chip)
    flyDanmaku(chip, source)
    const remain = danmakuRemain(stay, sentAt, Date.now())
    if (remain === 0) {
      if (openChip === chip) closeDanmaku()
      chip.remove()
      collapseDanmakuIfEmpty()
      return
    }
    if (remain != null) {
      window.setTimeout(() => {
        if (openChip === chip) closeDanmaku()
        chip.remove()
        collapseDanmakuIfEmpty()
      }, remain)
    }
  }).catch(() => {})
}

function keepChipInView(chip: HTMLElement) {
  const track = danmakuTrack.getBoundingClientRect()
  const rect = chip.getBoundingClientRect()
  const pad = 8
  if (rect.left < track.left + pad) danmakuTrack.scrollLeft = Math.max(0, danmakuTrack.scrollLeft - (track.left + pad - rect.left))
  else if (rect.right > track.right - pad) danmakuTrack.scrollLeft += rect.right - (track.right - pad)
}

function flyDanmaku(chip: HTMLElement, source?: HTMLElement) {
  const reveal = () => {
    chip.classList.remove('is-waiting')
    void chip.offsetWidth
    chip.classList.remove('is-squeezing')
    chip.classList.add('is-landing')
    keepChipInView(chip)
  }
  const from = source?.getBoundingClientRect()
  if (!from || from.width < 1 || !source) {
    reveal()
    return
  }
  const fly = document.createElement('span')
  fly.className = 'danmaku-fly'
  fly.dataset.tier = chip.dataset.tier || ''
  fly.textContent = source.textContent || ''
  const paint = getComputedStyle(source)
  fly.style.background = paint.backgroundColor
  fly.style.color = paint.color
  fly.style.left = `${from.left}px`
  fly.style.top = `${from.top}px`
  fly.style.width = `${from.width}px`
  fly.style.height = `${from.height}px`
  document.body.append(fly)
  const to = chip.getBoundingClientRect()
  const track = danmakuTrack.getBoundingClientRect()
  const land = danmakuFlyPoint({
    chipLeft: to.left,
    chipTop: to.top,
    chipWidth: to.width,
    chipHeight: to.height,
    trackLeft: track.left,
    trackTop: track.top,
    trackRight: track.right,
    trackBottom: track.bottom,
  })
  let done = false
  const finish = () => {
    if (done) return
    done = true
    fly.remove()
    reveal()
  }
  fly.addEventListener('transitionend', (event) => {
    if (event.propertyName === 'width') finish()
  })
  window.setTimeout(finish, 700)
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fly.classList.add('is-circle')
    fly.style.left = `${land.left}px`
    fly.style.top = `${land.top}px`
    fly.style.width = '16px'
    fly.style.height = '16px'
  }))
}

function removePosted(id: string) {
  if (!id) return
  const selector = `[data-id="${CSS.escape(id)}"]`
  for (const node of [...document.querySelectorAll<HTMLElement>(selector)]) {
    if (node === openChip) closeDanmaku()
    if (node === reportLine) hideReportChip()
    node.remove()
  }
  danmakuIds.delete(id)
  collapseDanmakuIfEmpty()
}

function clearLiveRoom() {
  screenList.replaceChildren()
  hideReportChip()
  closeReportSheet()
  reportToast.hidden = true
  danmakuTrack.replaceChildren()
  danmakuIds.clear()
  danmakuTrack.style.paddingRight = ''
  closeDanmaku()
  collapseDanmakuIfEmpty()
  hostSpeech.reset()
  caption.hidden = true
  captionContext.hidden = true
  captionContext.textContent = ''
  captionBody.textContent = ''
}

function restoreLiveRoom(event: { caption?: string, hostName?: string, replyTo?: { id?: string, nickname?: string, text?: string } | null, chats?: { id?: string, nickname?: string, avatarUrl?: string, text?: string, tier?: string, seconds?: number, price?: number, sentAt?: number, from?: string, playerId?: string }[] }) {
  for (const line of event.chats || []) {
    const item = addScreen({ id: line.id, nickname: line.nickname, text: line.text || '', tier: line.tier, from: line.from })
    addDanmaku(line, item)
    if (line.from !== 'character' && player?.id && line.playerId === player.id) {
      rememberMine({
        id: line.id || '',
        tier: line.tier || '',
        seconds: Number.isInteger(line.seconds) ? line.seconds : 0,
        name: '',
        price: kkAmount(line.price) ?? 0,
      }, line.text || '', Number(line.sentAt))
    }
  }
  if (event.caption) showCaption({ say: event.caption, hostName: event.hostName, replyTo: event.replyTo })
}

function hideReportChip() {
  reportLine?.classList.remove('is-reporting')
  reportLine = null
  reportChip.hidden = true
  screen.after(reportChip)
}

function closeReportSheet() {
  reportSheet.hidden = true
  reportError.textContent = ''
  reportReason.value = ''
  reporting = null
}

function showReportToast() {
  showWatchToast('✓ 举报已提交')
}

function openReportSheet() {
  if (!reportLine || reportLine.dataset.from === 'character') return
  if (!requireLogin()) return
  reporting = {
    id: reportLine.dataset.id || '',
    nickname: reportLine.dataset.nickname || '玩家',
    text: reportLine.dataset.text || '',
  }
  reportTarget.textContent = reportedLine(reporting.nickname, reporting.text)
  reportReason.value = ''
  reportError.textContent = ''
  hideReportChip()
  reportSheet.hidden = false
  reportReason.focus()
}

async function submitReport() {
  if (!reporting) return
  if (!requireLogin()) return
  const reason = reportReason.value.trim()
  if (!reason) {
    reportError.textContent = '请填写举报理由'
    return
  }
  reportSubmit.disabled = true
  reportError.textContent = ''
  try {
    const response = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-chat-token': player?.chatToken || '' },
      body: JSON.stringify({ messageId: reporting.id, reason }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || '举报提交失败')
    closeReportSheet()
    showReportToast()
  } catch (reason) {
    reportError.textContent = reason instanceof Error ? reason.message : '举报提交失败'
  } finally {
    reportSubmit.disabled = false
  }
}

function addScreen(event: { id?: string, nickname?: string, text: string, tier?: string, kind?: string, from?: string }) {
  if (event.id) {
    const existing = screenList.querySelector<HTMLElement>(`[data-id="${CSS.escape(event.id)}"]`)
    if (existing) return existing
  }
  const item = document.createElement('li')
  if (event.id) item.dataset.id = event.id
  item.dataset.kind = event.kind === 'gift' ? 'gift' : 'chat'
  item.dataset.from = event.from === 'character' ? 'character' : 'viewer'
  item.dataset.nickname = event.nickname || '玩家'
  item.dataset.text = event.text
  if (event.tier === 'blue' || event.tier === 'green' || event.tier === 'yellow' || event.tier === 'red') item.dataset.tier = event.tier
  const who = document.createElement('strong')
  who.textContent = event.nickname || '玩家'
  const text = document.createElement('span')
  text.textContent = event.text
  item.append(who, text)
  const stuck = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 28
  screenList.append(item)
  const ordinary = [...screenList.children].filter((line) => {
    const item = line as HTMLElement
    return item.dataset.kind !== 'gift' && item.dataset.from !== 'character' && !item.dataset.tier
  })
  while (ordinary.length > 50) {
    const dropped = ordinary.shift()
    if (dropped === reportLine) hideReportChip()
    dropped?.remove()
  }
  if (stuck) screen.scrollTop = screen.scrollHeight
  return item
}

function paintLiveMute() {
  const muted = video.muted !== false
  const icon = liveMute.querySelector('img')
  liveMute.setAttribute('aria-pressed', muted ? 'true' : 'false')
  liveMute.setAttribute('aria-label', muted ? '取消静音' : '静音')
  if (icon) icon.src = muted ? '/mute-icon.png' : '/sound-icon.png'
  liveMute.classList.toggle('is-muted', muted)
}

function openSound() {
  void openLiveSound(video).then((opened: boolean) => {
    if (opened && video.muted === false && video.paused === false) soundUnlock.disarm()
    else soundUnlock.arm()
    paintLiveMute()
  })
}

function keepLiveVideoInline(media: HTMLVideoElement) {
  media.playsInline = true
  media.controls = false
  media.autoplay = false
  media.removeAttribute('autoplay')
  media.muted = true
  media.defaultMuted = true
  media.setAttribute('muted', '')
  paintLiveMute()
  media.setAttribute('playsinline', '')
  media.setAttribute('webkit-playsinline', '')
  media.setAttribute('x5-playsinline', '')
  media.setAttribute('x5-video-player-type', 'h5')
  media.setAttribute('x5-video-player-fullscreen', 'false')
  media.disableRemotePlayback = true
}

function pictureReady() {
  return video.paused === false && video.readyState >= 2
}

function showLiveLoading() {
  if (pictureReady()) return
  if (video.readyState >= 2) {
    showLivePlay()
    return
  }
  hideLivePlay()
  liveLoading.hidden = false
}

function hideLiveLoading() {
  liveLoading.hidden = true
}

function showLivePlay() {
  if (pictureReady() || video.readyState < 2) {
    hideLivePlay()
    return
  }
  hideLiveLoading()
  livePlay.hidden = false
}

function hideLivePlay() {
  livePlay.hidden = true
}

function play(playbackUrl: string) {
  stopWhepOnly()
  stopPlayback?.()
  let active = true
  stopPlayback = () => { active = false }
  status.textContent = '正在等待画面'
  soundUnlock.disarm()
  keepLiveVideoInline(video)
  livePlayback = null
  startedByTap = false
  showLiveLoading()
  let soundTried = false
  const onTime = () => {
    if (!active) return
    if (pictureReady()) {
      hideLiveLoading()
      hideLivePlay()
      if (live) status.textContent = ''
      return
    }
    showLivePlay()
  }
  const onFrame = () => {
    if (!active) return
    if (video.paused) livePlayback?.play()
    showLivePlay()
  }
  video.addEventListener('timeupdate', onTime)
  video.addEventListener('loadeddata', onFrame)
  video.addEventListener('canplay', onFrame)
  video.addEventListener('pause', onFrame)
  void loadStreamPlayer().then(({ playPlatformStream }) => {
    if (!active || playingUrl !== playbackUrl) return
    const playback = playPlatformStream(video, playbackUrl, {
      onPlaying() {
        hideLiveLoading()
        hideLivePlay()
        if (live) status.textContent = ''
        if (soundTried) return
        soundTried = true
        if (liveSoundNeedsTap() && !startedByTap) {
          keepLiveVideoInline(video)
          soundUnlock.arm()
          paintLiveMute()
          return
        }
        openSound()
      },
    })
    livePlayback = playback
    if (!playback.supported) {
      hideLiveLoading()
      hideLivePlay()
      status.textContent = '当前浏览器不能播放平台转发的直播流'
      return
    }
    const cancel = stopPlayback
    stopPlayback = () => {
      active = false
      livePlayback = null
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('loadeddata', onFrame)
      video.removeEventListener('canplay', onFrame)
      video.removeEventListener('pause', onFrame)
      playback.stop()
      cancel?.()
    }
  })
  const cancel = stopPlayback
  stopPlayback = () => {
    active = false
    livePlayback = null
    video.removeEventListener('timeupdate', onTime)
    video.removeEventListener('loadeddata', onFrame)
    video.removeEventListener('canplay', onFrame)
    video.removeEventListener('pause', onFrame)
    cancel?.()
  }
}

function stopWhepOnly() {
  const stop = stopWhep
  stopWhep = null
  playingWhepUrl = ''
  stop?.()
}

function stopAllPlayback() {
  stopPlayback?.()
  stopPlayback = null
  stopWhepOnly()
}

function playWhep(whepUrl: string, fallbackUrl: string | null) {
  stopPlayback?.()
  stopPlayback = null
  stopWhepOnly()
  let active = true
  let detach: () => void = () => {}
  playingWhepUrl = whepUrl
  status.textContent = '正在等待画面'
  soundUnlock.disarm()
  keepLiveVideoInline(video)
  livePlayback = null
  startedByTap = false
  showLiveLoading()
  let soundTried = false

  const onTime = () => {
    if (!active) return
    if (pictureReady()) {
      hideLiveLoading()
      hideLivePlay()
      if (live) status.textContent = ''
      return
    }
    showLivePlay()
  }
  const onFrame = () => {
    if (!active) return
    if (video.paused) video.play().catch(() => {})
    showLivePlay()
  }
  const onPlaying = () => {
    hideLiveLoading()
    hideLivePlay()
    if (live) status.textContent = ''
    if (soundTried) return
    soundTried = true
    if (liveSoundNeedsTap() && !startedByTap) {
      keepLiveVideoInline(video)
      soundUnlock.arm()
      paintLiveMute()
      return
    }
    openSound()
  }
  video.addEventListener('timeupdate', onTime)
  video.addEventListener('loadeddata', onFrame)
  video.addEventListener('canplay', onFrame)
  video.addEventListener('pause', onFrame)
  video.addEventListener('loadeddata', onPlaying)
  detach = () => {
    video.removeEventListener('timeupdate', onTime)
    video.removeEventListener('loadeddata', onFrame)
    video.removeEventListener('canplay', onFrame)
    video.removeEventListener('pause', onFrame)
    video.removeEventListener('loadeddata', onPlaying)
  }
  stopWhep = () => { active = false; detach() }

  void watchStream(video, whepUrl).then((close) => {
    if (!active || playingWhepUrl !== whepUrl) {
      close()
      return
    }
    stopWhep = () => { active = false; detach(); close() }
  }).catch(() => {
    if (!active || playingWhepUrl !== whepUrl) return
    active = false
    detach()
    stopWhep = null
    playingWhepUrl = ''
    if (fallbackUrl) {
      play(fallbackUrl)
    } else {
      hideLiveLoading()
      status.textContent = '无法连接直播画面'
    }
  })
}

livePlay.addEventListener('click', () => {
  startedByTap = true
  if (video.paused) {
    keepLiveVideoInline(video)
    if (livePlayback) livePlayback.play()
    else video.play().catch(() => {})
    return
  }
  openSound()
})
video.addEventListener('volumechange', paintLiveMute)
bindLiveMuteButton(liveMute, video, {
  unlock: soundUnlock,
  openSound: () => {
    startedByTap = true
    openSound()
  },
  closeSound: closeLiveSound,
  paint: paintLiveMute,
})
paintLiveMute()

function formatDuration(seconds = 0) {
  const value = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor((value % 3600) / 60)
  const remain = value % 60
  return [hours, minutes, remain].map((part) => String(part).padStart(2, '0')).join(':')
}

function formatNextLabel(value?: string | null) {
  if (!value) return '尚未安排'
  const match = value.match(/^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}:\d{2})/)
  if (!match) return value
  const target = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const days = Math.round((target.getTime() - today.getTime()) / 86_400_000)
  if (days === 0) return `今天 ${match[4]}`
  if (days === 1) return `明日 ${match[4]}`
  return `${Number(match[2])}月${Number(match[3])}日 ${match[4]}`
}

function replayDate(iso?: string) {
  if (!iso) return '回放'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '回放'
  return `${date.getMonth() + 1}月${date.getDate()}日`
}

function replayLength(seconds = 0) {
  if (!Number.isFinite(seconds) || seconds <= 0) return ''
  return formatDuration(seconds).replace(/^00:/, '')
}

function replayClock(seconds = 0) {
  const value = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  const text = formatDuration(value)
  return text.startsWith('00:') ? text.slice(3) : text
}

function replayDuration(video: HTMLVideoElement) {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration
  const fallback = Number(video.dataset.seconds || 0)
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0
}

function paintReplayPlayer() {
  const media = activeReplayVideo
  if (!media) return
  const duration = replayDuration(media)
  const current = Number.isFinite(media.currentTime) ? media.currentTime : 0
  if (!replaySeeking) replaySeek.value = duration > 0 ? String(Math.round((current / duration) * 1000)) : '0'
  replayTime.textContent = `${replayClock(current)} / ${replayClock(duration)}`
  replayPause.textContent = media.paused ? '▶' : '❚❚'
  replayPause.setAttribute('aria-label', media.paused ? '播放' : '暂停')
}

function closeReplayPlayer() {
  const media = activeReplayVideo
  if (media) media.pause()
  if (media && activeReplayHome) {
    if (activeReplayPlay) activeReplayHome.append(media, activeReplayPlay)
    else activeReplayHome.append(media)
  }
  if (activeReplayPlay) activeReplayPlay.hidden = false
  activeReplayVideo = null
  activeReplayHome = null
  activeReplayPlay = null
  activeReplayPlayClip = null
  replaySeeking = false
  replayPlayer.hidden = true
  document.body.classList.remove('replay-player-open')
}

function openReplayPlayer(video: HTMLVideoElement, frame: HTMLElement, playButton: HTMLButtonElement, playClip: () => void) {
  if (activeReplayVideo && activeReplayVideo !== video) closeReplayPlayer()
  activeReplayVideo = video
  activeReplayHome = frame
  activeReplayPlay = playButton
  activeReplayPlayClip = playClip
  video.controls = false
  video.muted = false
  playButton.hidden = true
  replayPlayerStage.append(video)
  replayPlayer.hidden = false
  document.body.classList.add('replay-player-open')
  playClip()
  paintReplayPlayer()
}

const hostName = document.querySelector<HTMLElement>('#host-name')!
const boot = document.querySelector<HTMLElement>('#boot')!
const bootText = boot.querySelector('p')!
let roomStatus = ''
let lobbyReplayKey = ''
let replayListEpoch = 0
let exitUrl = ''

function enterLiveStudio() {
  closeReplayPlayer()
  for (const stop of stopReplays) stop()
  stopReplays = []
  replayListEpoch += 1
  lobbyReplayKey = ''
  replayList.replaceChildren()
  lobby.hidden = true
  studio.hidden = false
  boot.hidden = true
  document.body.classList.remove('is-resting')
  showLiveLoading()
}

function showLobby(body: { status?: string, aspectRatio?: string, hostName?: string, nextStart?: string | null, replayUrl?: string | null, exitUrl?: string | null, replays?: { url: string, startedAt?: string, title?: string, seconds?: number, kind?: string }[], records?: { startedAt: string, endedAt: string, seconds: number, viewers?: number, chats?: number }[] }) {
  exitUrl = watchReturnUrl(body.exitUrl, location.origin)
  const label = body.hostName || '主播'
  hostName.textContent = label
  const aspect = body.aspectRatio === '16:9' ? '16:9' : '9:16'
  stage.dataset.aspect = aspect
  boot.hidden = true
  const onAir = body.status === 'live' || body.status === 'starting'
  const resting = !onAir
  if (!resting) closeReplayPlayer()
  lobby.hidden = !resting
  studio.hidden = resting
  document.body.classList.toggle('is-resting', resting)
  if (resting) {
    hideLiveLoading()
    hideLivePlay()
  } else showLiveLoading()
  nextStart.textContent = formatNextLabel(body.nextStart)
  const items = body.records || []
  const latest = items[0]
  statViewers.textContent = String(latest?.viewers || 0)
  statChats.textContent = String(latest?.chats || 0)
  statDuration.textContent = formatDuration(latest?.seconds || 0)
  recordLine.textContent = latest ? `${label} · 本场已结束` : '还没有直播记录'
  records.replaceChildren()
  recordsEmpty.hidden = true
  const nextReplayKey = JSON.stringify({
    resting,
    aspect,
    replayUrl: body.replayUrl || '',
    replays: (body.replays || []).map((item) => item.url),
  })
  if (resting && nextReplayKey === lobbyReplayKey && replayList.childElementCount > 0) return
  lobbyReplayKey = nextReplayKey
  replayListEpoch += 1
  closeReplayPlayer()
  for (const stop of stopReplays) stop()
  stopReplays = []
  replayList.replaceChildren()
  const clips = [
    ...(body.replayUrl ? [{ url: body.replayUrl, startedAt: '', title: '', seconds: 0, kind: 'file' }] : []),
    ...((body.replays || []).map((item) => ({ url: item.url, startedAt: item.startedAt || '', title: item.title || '', seconds: item.seconds || 0, kind: item.kind || 'file' }))),
  ]
  replay.hidden = false
  replayEmpty.hidden = clips.length > 0
  if (!resting || clips.length === 0) return
  for (const clip of clips) {
    const block = document.createElement('div')
    block.className = 'replay-item'
    const frame = document.createElement('div')
    frame.className = 'preview-stage'
    frame.dataset.aspect = aspect
    const video = document.createElement('video')
    video.controls = false
    video.muted = true
    video.playsInline = true
    video.setAttribute('playsinline', '')
    video.setAttribute('webkit-playsinline', '')
    video.disableRemotePlayback = true
    video.preload = 'metadata'
    video.dataset.seconds = String(clip.seconds || 0)
    const playButton = document.createElement('button')
    playButton.type = 'button'
    playButton.className = 'replay-play'
    playButton.setAttribute('aria-label', '播放')
    playButton.textContent = '▶'
    frame.append(video, playButton)
    const caption = document.createElement('p')
    const title = document.createElement('span')
    title.textContent = clip.title || replayDate(clip.startedAt)
    const length = document.createElement('span')
    length.textContent = replayLength(clip.seconds)
    caption.append(title, length)
    video.addEventListener('loadedmetadata', () => {
      if (!length.textContent && Number.isFinite(video.duration) && video.duration > 0) length.textContent = replayLength(video.duration)
    })
    block.append(frame, caption)
    replayList.append(block)
    let opened = false
    let replayActive = false
    let playClip = () => {}
    const showPlay = () => { playButton.hidden = false }
    const hidePlay = () => { playButton.hidden = true }
    const resetReplay = () => {
      replayActive = false
      video.controls = false
      if (activeReplayVideo === video) paintReplayPlayer()
      else showPlay()
    }
    const startReplay = () => {
      opened = true
      replayActive = true
      video.muted = false
      video.controls = false
      hidePlay()
      for (const other of replayList.querySelectorAll('video')) {
        if (other === video) continue
        other.pause()
      }
      openReplayPlayer(video, frame, playButton, () => {
        playClip()
      })
    }
    video.addEventListener('play', () => { hidePlay(); if (activeReplayVideo === video) paintReplayPlayer() })
    video.addEventListener('pause', () => { if (!opened) showPlay(); if (activeReplayVideo === video) paintReplayPlayer() })
    video.addEventListener('timeupdate', () => { if (activeReplayVideo === video) paintReplayPlayer() })
    video.addEventListener('loadedmetadata', () => { if (activeReplayVideo === video) paintReplayPlayer() })
    video.addEventListener('ended', resetReplay)
    video.addEventListener('click', () => {
      if (activeReplayVideo !== video) startReplay()
    })
    playButton.addEventListener('click', (event) => {
      event.stopPropagation()
      startReplay()
    })
    video.preload = 'metadata'
    video.src = clip.url
    playClip = () => { video.play().then(() => { if (activeReplayVideo !== video) video.pause() }).catch(() => {}) }
  }
}

let lobbyRequest = 0
function refreshLobby() {
  const request = ++lobbyRequest
  return fetch('/api/live')
    .then((response) => response.json())
    .then((body) => {
      if (request === lobbyRequest) showLobby(body)
    })
    .catch(() => {
      if (request !== lobbyRequest || boot.hidden) return
      bootText.textContent = '开播状态暂时无法确认'
    })
}

function showCaption(event: { say?: string, hostName?: string, replyTo?: { id?: string, nickname?: string, text?: string } | null, start?: number, end?: number }) {
  const say = event.say || ''
  if (!say) {
    finishReply()
    caption.hidden = true
    captionContext.hidden = true
    captionContext.textContent = ''
    captionBody.textContent = ''
    return
  }
  const reply = event.replyTo?.text ? event.replyTo : null
  if (reply?.text) noteReply(reply.text, reply.id || '')
  captionContext.hidden = !reply
  captionContext.textContent = reply ? `正在回复 · ${reply.nickname || '观众'}: ${reply.text}` : ''
  captionHost.textContent = `${event.hostName || hostName.textContent || '主播'}:`
  captionBody.textContent = say
  caption.hidden = false
}

function onRoomEvent(event: { type: string, id?: string, say?: string, hostName?: string, replyTo?: { id?: string, nickname?: string, text?: string } | null, start?: number, end?: number, nickname?: string, avatarUrl?: string, text?: string, tier?: string, seconds?: number, price?: number, sentAt?: number, error?: string, reason?: string, status?: string, playbackUrl?: string, whepUrl?: string, caption?: string, chats?: { id?: string, nickname?: string, avatarUrl?: string, text?: string, tier?: string, seconds?: number, price?: number, sentAt?: number, from?: string }[], items?: { id?: string, tier?: string, text?: string, seconds?: number, price?: number, sentAt?: number, status?: MineDanmaku['status'] }[], count?: number, viewers?: { nickname?: string, avatarUrl?: string }[], name?: string, emoji?: string, balance?: number, currency?: string, from?: string }) {
  if (event.type === 'audience') showAudience(event)
  if (event.type === 'speech') hostSpeech.delay(() => showCaption(event))
  if (event.type === 'chat') {
    const show = () => {
      const line = addScreen({ id: event.id, nickname: event.nickname, avatarUrl: event.avatarUrl, text: event.text || '', tier: event.tier, from: event.from })
      addDanmaku(event, line)
    }
    if (event.from === 'character') hostSpeech.delay(show)
    else show()
  }
  if ((event.type === 'chat.removed' || event.type === 'danmaku.removed') && event.id) removePosted(event.id)
  if (event.type === 'danmaku') addDanmaku(event)
  if (event.type === 'gift') {
    addScreen({ nickname: event.nickname, avatarUrl: event.avatarUrl, text: giftCaption(event.name || ''), kind: 'gift' })
    if (event.emoji) floatGift(event.emoji)
  }
  if (event.type === 'danmaku.paid') {
    if (outgoing) {
      rememberMine({
        id: event.id || '',
        tier: event.tier || outgoing.danmaku.tier,
        seconds: Number.isInteger(event.seconds) ? event.seconds : outgoing.danmaku.seconds,
        name: event.name || outgoing.danmaku.name,
        price: kkAmount(event.price) ?? outgoing.danmaku.price,
      }, outgoing.text)
      outgoing = null
      chat.reset()
    }
    sending = false
    if (typeof event.balance === 'number') showBalance(event.balance, event.currency)
    releaseChosenTier()
  }
  if (event.type === 'danmaku.mine') mergeMineResults(event.items || [])
  if (event.type === 'danmaku.returned') {
    returnMine(event.id || '', event.reason || 'timeout', kkAmount(event.price) ?? undefined)
    if (event.id) removePosted(event.id)
    if (typeof event.balance === 'number') showBalance(event.balance, event.currency)
  }
  if (event.type === 'session.replaced') {
    showGuest()
    openKickDialog(event.message || '再其他端登陆了')
    return
  }
  if (event.type === 'error') {
    sending = false
    outgoing = null
    if (typeof event.balance === 'number') showBalance(event.balance)
    syncSendLabel()
    if (String(event.error || '').startsWith('禁止发言')) {
      void refreshMute().then(() => updateComposer())
    }
    if (event.error === '请先完成登录') {
      if (!kickDialog.hidden) return
      if (player) showGuest()
      else openLoginDialog()
    } else if (event.error === '当前没有直播') {
      error.textContent = ''
      showWatchToast('当前没有直播')
    } else if (event.error === 'Funloom 请求失败，请重试') {
      showFunloomRetry()
    } else {
      error.textContent = event.error || ''
    }
  }
  if (event.type === 'session.closed') {
    live = false
    playingUrl = ''
    stopAllPlayback()
    soundUnlock.disarm()
    video.muted = true
    paintLiveMute()
    hideLiveLoading()
    hideLivePlay()
    status.textContent = closedReason(event.reason)
    hostSpeech.reset()
    caption.hidden = true
    skipChargeConfirm = false
  }
  if (event.type === 'live.state') {
    const onAir = event.status === 'live' || event.status === 'starting'
    const wasOnAir = roomStatus === 'live' || roomStatus === 'starting'
    if (onAir && !wasOnAir) {
      clearLiveRoom()
      restoreLiveRoom(event)
    }
    if (onAir) enterLiveStudio()
    roomStatus = event.status || ''
    const whepUrl = typeof event.whepUrl === 'string' ? event.whepUrl : ''
    const fallbackUrl = typeof event.playbackUrl === 'string' ? event.playbackUrl : ''
    live = event.status === 'live' && Boolean(whepUrl || fallbackUrl)
    if (live) {
      if (whepUrl) {
        if (playingWhepUrl !== whepUrl) playWhep(whepUrl, fallbackUrl || null)
      } else if (fallbackUrl && playingUrl !== fallbackUrl) {
        play(fallbackUrl)
      }
    }
    if (!live) {
      playingUrl = ''
      stopAllPlayback()
      soundUnlock.disarm()
      video.muted = true
      paintLiveMute()
      status.textContent = event.status === 'starting' ? '正在开播' : ''
      if (event.status === 'starting') showLiveLoading()
      else { hideLiveLoading(); hideLivePlay() }
    }
    refreshLobby()?.catch(() => {})
  }
  updateComposer()
}

function connect() {
  socket?.close()
  queuedSend = false
  roomStatus = ''
  socket = openRoomSocket(player, onRoomEvent, {
    onStatus(status: string) {
      if (status === 'open' && error.textContent === '连接已断开，正在重连') error.textContent = ''
      if (status === 'open') queuedSend = false
      if (status === 'reconnecting' && sending && !queuedSend) {
        sending = false
        outgoing = null
        error.textContent = '连接已断开，正在重连'
        syncSendLabel()
      } else if (status === 'reconnecting' && (sending || queuedSend)) {
        error.textContent = '连接已断开，正在重连'
      }
    },
  })
}

function watchingAsGuest() {
  return sessionStorage.getItem(guestKey) === '1'
}

function showGuest() {
  sessionStorage.removeItem(playerKey)
  localStorage.removeItem(playerKey)
  sessionStorage.setItem(guestKey, '1')
  player = null
  identity.hidden = true
  gate.hidden = false
  walletRow.hidden = true
  closeKickDialog()
  closeLoginDialog()
  tierChosen = false
  selectedTierId = ''
  defaultDanmakuId = ''
  muteUntil = 0
  updateComposer()
  connect()
}

function showPlayer(next: { id: string, nickname: string, avatarUrl: string, chatToken: string, appId?: string }) {
  const raw = JSON.stringify(next)
  sessionStorage.setItem(playerKey, raw)
  localStorage.setItem(playerKey, raw)
  sessionStorage.removeItem(guestKey)
  player = next
  loadMines()
  gate.hidden = true
  closeLoginDialog()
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
  refreshWallet()
  void syncDefaultDanmaku()
  void refreshMute().then(() => updateComposer())
}

function storedPlayer() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const value = JSON.parse(store.getItem(playerKey) || '')
      if (value && typeof value.id === 'string' && typeof value.chatToken === 'string' && typeof value.appId === 'string') return value
    } catch {
      /* 没有已保存的登录 */
    }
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
  window.history.replaceState(null, '', '/watch')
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

function signedIn() {
  return Boolean(player?.chatToken)
}

function openKickDialog(message = '再其他端登陆了') {
  closeLoginDialog()
  kickTitle.textContent = message
  kickDialog.hidden = false
}

function closeKickDialog() {
  kickDialog.hidden = true
}

function openLoginDialog() {
  loginDialog.hidden = false
  loginDialogError.textContent = ''
  loginGo.disabled = false
}

function closeLoginDialog() {
  loginDialog.hidden = true
  loginDialogError.textContent = ''
}

function requireLogin() {
  if (signedIn()) return true
  openLoginDialog()
  return false
}

async function startLogin() {
  loginGo.disabled = true
  loginDialogError.textContent = ''
  loginError.textContent = ''
  try {
    const config = await loginConfig()
    if (!config.configured) {
      loginDialogError.textContent = '请先在管理后台填写 Funloom 登录参数'
      loginGo.disabled = false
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
    const message = reason instanceof Error ? reason.message : 'Funloom 登录失败，请重试'
    loginDialogError.textContent = message
    loginError.textContent = message
    loginGo.disabled = false
  }
}

document.querySelector('#login-cancel')!.addEventListener('click', () => closeLoginDialog())
loginGo.addEventListener('click', () => { void startLogin() })
loginDialog.addEventListener('click', (event) => event.stopPropagation())
kickOk.addEventListener('click', () => {
  closeKickDialog()
  showGuest()
})
kickDialog.addEventListener('click', (event) => event.stopPropagation())
composer.addEventListener('click', (event) => {
  if (!requireLogin()) {
    event.preventDefault()
    return
  }
  if (mutedNow() || input.readOnly) {
    event.preventDefault()
    void guardMuted()
  }
})

async function leaveWatch() {
  let target = exitUrl
  if (!target) {
    try {
      const body = await fetch('/api/live').then((response) => response.json())
      target = watchReturnUrl(body.exitUrl, location.origin)
      exitUrl = target
    } catch {
      target = ''
    }
  }
  if (target) location.href = target
}

lobbyBack.addEventListener('click', () => { void leaveWatch() })
roomBack.addEventListener('click', () => { void leaveWatch() })
replayExit.addEventListener('click', () => { closeReplayPlayer() })
replayPause.addEventListener('click', () => {
  const media = activeReplayVideo
  if (!media) return
  if (media.paused) activeReplayPlayClip?.()
  else media.pause()
  paintReplayPlayer()
})
replaySeek.addEventListener('input', () => {
  const media = activeReplayVideo
  if (!media) return
  replaySeeking = true
  const duration = replayDuration(media)
  if (duration > 0) media.currentTime = (Number(replaySeek.value) / 1000) * duration
  paintReplayPlayer()
})
replaySeek.addEventListener('change', () => { replaySeeking = false })

window.setInterval(() => {
  const now = Date.now()
  const before = mines.length
  for (let index = mines.length - 1; index >= 0; index -= 1) {
    if (!mineStillVisible(mines[index], now)) mines.splice(index, 1)
  }
  if (!scSheet.hidden && (mines.length !== before || mines.some((item) => item.status === 'waiting'))) renderMine(now)
}, 1000)
const danmakuRow = document.querySelector<HTMLElement>('.danmaku-row')!
const danmakuBar = danmakuRow.querySelector<HTMLElement>('.danmaku-bar')!
let danmakuRowOpen = false
let danmakuRowWait = Promise.resolve()
function waitForDanmakuRow() {
  return new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      danmakuBar.removeEventListener('transitionend', onEnd)
      resolve()
    }
    const onEnd = (event: TransitionEvent) => {
      if (event.target !== danmakuBar) return
      if (event.propertyName === 'max-width' || event.propertyName === 'opacity') finish()
    }
    danmakuBar.addEventListener('transitionend', onEnd)
    window.setTimeout(finish, 320)
  })
}
function setDanmakuRowOpen(open: boolean) {
  if (danmakuRowOpen === open) return danmakuRowWait
  danmakuRowOpen = open
  danmakuRow.classList.toggle('is-collapsed', !open)
  danmakuSc.textContent = open ? 'SC>' : '<SC'
  danmakuSc.setAttribute('aria-expanded', String(open))
  danmakuSc.setAttribute('aria-label', open ? '收起弹幕' : '展开弹幕')
  if (!open) closeDanmaku()
  danmakuRowWait = waitForDanmakuRow()
  return danmakuRowWait
}
function collapseDanmakuIfEmpty() {
  if (!danmakuTrack.children.length) void setDanmakuRowOpen(false)
}
danmakuSc.addEventListener('click', () => setDanmakuRowOpen(!danmakuRowOpen))
input.addEventListener('input', () => {
  if (blockIfMuted()) return
  syncSendLabel()
})
input.addEventListener('focus', () => {
  if (!signedIn()) return
  void guardMuted().then((blocked) => {
    if (blocked) input.blur()
  })
})
scButton.addEventListener('click', () => {
  if (!requireLogin()) return
  setScOpen(scSheet.hidden)
})
document.querySelector('#sc-close')!.addEventListener('click', () => setScOpen(false))
scSheet.addEventListener('click', (event) => event.stopPropagation())
minePrev.addEventListener('click', () => {
  minePageIndex -= 1
  closeMineSwipe()
  renderMine()
})
mineNext.addEventListener('click', () => {
  minePageIndex += 1
  closeMineSwipe()
  renderMine()
})
mineList.addEventListener('pointerdown', (event) => {
  const target = event.target as Element
  if (target.closest('.mine-delete')) return
  const row = target.closest<HTMLElement>('.mine-swipe')
  if (!row) {
    closeMineSwipe()
    return
  }
  const card = row.querySelector<HTMLElement>('.mine-card')
  if (!card) return
  if (openMineKey && openMineKey !== row.dataset.key) closeMineSwipe()
  mineDrag = {
    row,
    card,
    startX: event.clientX,
    startY: event.clientY,
    origin: row.classList.contains('is-open') ? -mineDeleteWidth : 0,
    offset: row.classList.contains('is-open') ? -mineDeleteWidth : 0,
    pointerId: event.pointerId,
    locked: false,
  }
  card.style.transition = 'none'
  row.setPointerCapture(event.pointerId)
})
mineList.addEventListener('pointermove', (event) => {
  if (!mineDrag || event.pointerId !== mineDrag.pointerId) return
  const dx = event.clientX - mineDrag.startX
  const dy = event.clientY - mineDrag.startY
  if (!mineDrag.locked) {
    if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
      mineDrag.card.style.transition = ''
      mineDrag.row.classList.remove('is-dragging')
      mineDrag = null
      return
    }
    if (Math.abs(dx) < 8) return
    mineDrag.locked = true
    mineDrag.row.classList.add('is-dragging')
  }
  mineDrag.offset = Math.min(0, Math.max(-mineDeleteWidth, mineDrag.origin + dx))
  mineDrag.card.style.transform = `translateX(${mineDrag.offset}px)`
})
function finishMineDrag(event: PointerEvent) {
  if (!mineDrag || event.pointerId !== mineDrag.pointerId) return
  const { row, card, offset } = mineDrag
  card.style.transition = ''
  row.classList.remove('is-dragging')
  if (offset <= -mineDeleteWidth / 2) {
    row.classList.add('is-open')
    card.style.transform = `translateX(-${mineDeleteWidth}px)`
    openMineKey = row.dataset.key || ''
  } else {
    row.classList.remove('is-open')
    card.style.removeProperty('transform')
    if (openMineKey === row.dataset.key) openMineKey = ''
  }
  mineDrag = null
}
mineList.addEventListener('pointerup', finishMineDrag)
mineList.addEventListener('pointercancel', finishMineDrag)
mineList.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('.mine-delete')
  if (!button) return
  const key = button.closest<HTMLElement>('.mine-swipe')?.dataset.key || ''
  if (key) deleteMine(key)
})

tierSheet.addEventListener('click', (event) => {
  const target = event.target as Element
  if (target.closest('.tier-default')) return
  const card = target.closest<HTMLElement>('.tier-card')
  if (!card) return
  if (blockIfMuted()) return
  for (const item of tierSheet.querySelectorAll('.tier-card')) item.classList.toggle('is-selected', item === card)
  selectedTierId = card.dataset.itemId || ''
  tierSummary.textContent = card.dataset.summary || ''
  tierChosen = true
  syncSendLabel()
  setTierOpen(false)
  input.focus()
})
tierGrid.addEventListener('change', (event) => {
  const box = event.target as HTMLInputElement
  if (box.type !== 'checkbox' || !box.closest('.tier-default')) return
  if (blockIfMuted()) {
    box.checked = !box.checked
    return
  }
  const item = tiers.find((entry) => entry.itemId === box.dataset.itemId)
  if (!item) return
  if (!box.checked) {
    void saveDefaultDanmaku('')
    tierChosen = false
    syncSendLabel()
    return
  }
  void saveDefaultDanmaku(item.itemId)
  for (const other of tierGrid.querySelectorAll<HTMLInputElement>('.tier-default input')) other.checked = other === box
  selectedTierId = item.itemId
  tierSummary.textContent = tierSummaryText(item)
  tierChosen = true
  for (const card of tierSheet.querySelectorAll('.tier-card')) card.classList.toggle('is-selected', (card as HTMLElement).dataset.itemId === item.itemId)
  syncSendLabel()
  showTierDefaultToast(item)
  setTierOpen(false)
  input.focus()
})
document.querySelector('#tier-close')!.addEventListener('click', () => setTierOpen(false))
changeTier.addEventListener('click', () => {
  if (!requireLogin()) return
  void guardMuted().then((blocked) => {
    if (blocked) return
    setTierOpen(true)
    loadTiers()
  })
})

function postChat(text: string) {
  if (!player?.chatToken) {
    error.textContent = '请先登录后再发言'
    return
  }
  const danmaku = chosenDanmaku()
  if (!selectedTierId || !socket) return
  sending = true
  outgoing = { text, danmaku }
  syncSendLabel()
  try {
    const delivery = socket.send(JSON.stringify({
      type: 'chat',
      text,
      itemId: selectedTierId,
      idempotencyKey: createChatKey(),
    }))
    queuedSend = delivery === 'queued'
    error.textContent = queuedSend ? '连接已断开，正在重连' : ''
  } catch {
    sending = false
    outgoing = null
    queuedSend = false
    syncSendLabel()
    error.textContent = '弹幕发送失败，请重试'
  }
}

function openChargeConfirm() {
  const item = selectedTier()
  if (!item) return
  const copy = tierChoiceCopy({ tone: tierTone(item.name), price: item.exchangePrice })
  chargeTitle.textContent = copy.title
  chargeDetail.textContent = copy.detail
  chargeSkip.checked = false
  chargeConfirm.hidden = false
}

chat.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!requireLogin()) return
  void guardMuted().then((blocked) => {
    if (blocked) return
    const text = String(new FormData(chat).get('text') || '').trim()
    if (!tierChosen) {
      setTierOpen(true)
      loadTiers()
      return
    }
    if (!text) return
    if (!skipChargeConfirm) {
      openChargeConfirm()
      return
    }
    postChat(text)
  })
})
document.querySelector('#charge-cancel')!.addEventListener('click', () => {
  chargeConfirm.hidden = true
  input.focus()
})
document.querySelector('#charge-ok')!.addEventListener('click', () => {
  const text = input.value.trim()
  if (chargeSkip.checked) skipChargeConfirm = true
  chargeConfirm.hidden = true
  if (!text) return
  void guardMuted().then((blocked) => {
    if (blocked) return
    postChat(text)
  })
})

window.addEventListener('beforeunload', () => stopAllPlayback())

async function finishRecharge() {
  const query = new URLSearchParams(location.search)
  if (!query.get('funloomSessionId')) return
  try {
    const config = await loginConfig()
    if (!config.configured) throw new Error('请先在管理后台填写 Funloom 登录参数')
    const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
    const funloom = createFunloomBrowserClient({
      appId: config.appId,
      apiBaseUrl: config.apiBaseUrl,
      frontendBaseUrl: config.frontendBaseUrl,
      window,
    })
    const parsed = funloom.recharge.parseReturnUrl(location.href)
    if (!parsed.sessionId) return
    const session = await funloom.recharge.pollPublicSession(parsed.sessionId)
    window.history.replaceState(null, '', '/watch')
    if (session.status === 'paid') {
      giftsStatus.hidden = false
      giftsStatus.textContent = '充值已到账'
      await refreshWallet()
    } else if (['failed', 'expired', 'canceled', 'cancelled'].includes(session.status)) {
      error.textContent = '支付未完成'
    } else {
      error.textContent = '充值结果暂时无法确认'
    }
  } catch {
    window.history.replaceState(null, '', '/watch')
    error.textContent = '充值结果暂时无法确认'
  }
}

const tiersReady = loadTiers()
const returning = await finishCallback().catch((reason) => {
  loginError.textContent = reason instanceof Error ? reason.message : 'Funloom 登录失败，请重试'
  return true
})
if (!returning) {
  const saved = storedPlayer()
  if (!saved) {
    if (watchingAsGuest()) showGuest()
    else location.replace('/dlm?funloom=1')
  } else {
    try {
      const config = await loginConfig()
      if (!config?.appId || saved.appId !== config.appId) {
        sessionStorage.removeItem(playerKey)
        localStorage.removeItem(playerKey)
        location.replace('/dlm?funloom=1')
      } else {
        const response = await fetch('/api/funloom/me', { headers: { 'x-chat-token': saved.chatToken } })
        if (!response.ok) {
          location.replace('/dlm?funloom=1')
        } else {
          const body = await response.json().catch(() => ({}))
          showPlayer({
            id: body.id || saved.id,
            nickname: body.nickname || saved.nickname || '',
            avatarUrl: body.avatarUrl || '',
            chatToken: saved.chatToken,
            appId: saved.appId,
          })
          await finishRecharge()
        }
      }
    } catch {
      location.replace('/dlm?funloom=1')
    }
  }
}
if (storedPlayer() || watchingAsGuest()) refreshLobby()?.catch(() => {})
if (!socket && (storedPlayer() || watchingAsGuest())) connect()
updateComposer()
await tiersReady
