import { callbackProblem, displayName, viewerExternalUserId } from './funloom.js'
import { danmakuDetailBox, danmakuDetailCopy, danmakuEntry, danmakuFlyPoint, danmakuPrice, danmakuProgress, danmakuRemain, mineCardCopy, mineStillVisible, tierChoiceCopy } from './danmakuOrder.js'
import { diamondLabel, giftCaption } from './giftCopy.js'
import { openRoomSocket } from './room.js'
import { playPlatformStream } from './flvPlayer.js'
import { closedReason } from './whep.js'

const gate = document.querySelector<HTMLElement>('#gate')!
const loginError = document.querySelector<HTMLElement>('#login-error')!
const loginButton = document.querySelector<HTMLButtonElement>('#login')!
const logoutButton = document.querySelector<HTMLButtonElement>('#logout')!
const studio = document.querySelector<HTMLElement>('#studio')!
const identity = document.querySelector<HTMLElement>('#player')!
const avatar = document.querySelector<HTMLImageElement>('#avatar')!
const name = document.querySelector<HTMLElement>('#name')!
const stage = document.querySelector<HTMLElement>('#stage')!
const video = document.querySelector<HTMLVideoElement>('#video')!
const unmute = document.querySelector<HTMLButtonElement>('#unmute')!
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
let stopReplays: Array<() => void> = []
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
  if (!(event.target as Element).closest('#tier-sheet, #send')) setTierOpen(false)
  if ((event.target as Element).closest('button, .audience-list, #sc-sheet, #tier-sheet, input, form, .dock, .room-bar')) return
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
const danmakuTrack = document.querySelector<HTMLElement>('#danmaku-track')!
const danmakuDetail = document.querySelector<HTMLElement>('#danmaku-detail')!
const danmakuDetailMeta = document.querySelector<HTMLElement>('#danmaku-detail-meta')!
const danmakuDetailText = document.querySelector<HTMLElement>('#danmaku-detail-text')!
const danmakuSc = document.querySelector<HTMLButtonElement>('#danmaku-sc')!
const caption = document.querySelector<HTMLElement>('#caption')!
const captionContext = document.querySelector<HTMLElement>('#caption-context')!
const captionHost = document.querySelector<HTMLElement>('#caption-host')!
const captionBody = document.querySelector<HTMLElement>('#caption-body')!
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
    error.textContent = reason instanceof Error ? reason.message : '充值暂时无法开始'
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

const playerKey = 'live.funloom.player'
const stateKey = 'live.funloom.state'
const externalKey = 'live.funloom.externalUserId'

let socket: { readyState: number, send: (data: string) => 'sent' | 'queued', close: () => void } | null = null
let queuedSend = false
let stopPlayback: (() => void) | null = null
let playingUrl = ''
let live = false
let player: { id: string, nickname: string, avatarUrl: string, chatToken: string } | null = null
let tierChosen = false
let sending = false
let outgoing: { text: string, danmaku: { tier: string, seconds: number, name: string, price: number } } | null = null
let tiers: { itemId: string, name: string, exchangePrice: number, seconds: number }[] = []
let selectedTierId = ''
let skipChargeConfirm = false

function selectedTier() {
  return tiers.find((item) => item.itemId === selectedTierId) || null
}

function syncSendLabel() {
  const hasText = Boolean(input.value.trim())
  send.textContent = tierChosen ? '发送' : '选档'
  send.disabled = sending || (tierChosen && !hasText)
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

function renderTiers() {
  const selected = tiers.find((item) => item.itemId === selectedTierId) || tiers[0]
  selectedTierId = selected?.itemId || ''
  if (!selected) tierChosen = false
  tierSummary.textContent = selected ? tierSummaryText(selected) : ''
  tierEmpty.hidden = tiers.length > 0
  tierGrid.replaceChildren()
  for (const item of tiers) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'tier-card'
    button.dataset.tier = tierTone(item.name)
    button.dataset.itemId = item.itemId
    button.dataset.summary = tierSummaryText(item)
    if (item.itemId === selectedTierId) button.classList.add('is-selected')
    const mark = document.createElement('span')
    mark.className = 'tier-mark'
    mark.textContent = '✓'
    const title = document.createElement('strong')
    title.textContent = item.name
    const price = document.createElement('span')
    price.textContent = diamondLabel(item.exchangePrice)
    const duration = document.createElement('span')
    duration.className = 'tier-meta'
    duration.textContent = `${Number.isInteger(item.seconds) ? item.seconds : 0} 秒`
    button.append(mark, title, price, duration)
    tierGrid.append(button)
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
  input.placeholder = signedIn ? '说点什么…' : '请先登录后再发言'
  syncSendLabel()
}

function setScOpen(open: boolean) {
  scSheet.hidden = !open
  scButton.setAttribute('aria-expanded', open ? 'true' : 'false')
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
  tier: 'blue' | 'green' | 'yellow' | 'red'
  name: string
  text: string
  seconds: number
  price: number
  sentAt: number
  status: 'waiting' | 'replying' | 'replied' | 'returned'
}
const mineList = document.querySelector<HTMLElement>('#mine-list')!
const mineEmpty = document.querySelector<HTMLElement>('#mine-empty')!
const mines: MineDanmaku[] = []

function renderMine(now = Date.now()) {
  for (let index = mines.length - 1; index >= 0; index -= 1) {
    if (!mineStillVisible(mines[index], now)) mines.splice(index, 1)
  }
  mineList.replaceChildren()
  mineEmpty.hidden = mines.length > 0
  for (const item of mines) {
    const copy = mineCardCopy(item, now)
    const card = document.createElement('article')
    card.className = 'mine-card'
    card.dataset.tier = item.tier
    const heading = document.createElement('p')
    heading.textContent = copy.meta
    const body = document.createElement('p')
    body.textContent = copy.text
    card.append(heading, body)
    mineList.append(card)
  }
}

function rememberMine(danmaku: { tier: string, seconds: number, name: string, price: number }, text: string) {
  if (danmaku.tier !== 'blue' && danmaku.tier !== 'green' && danmaku.tier !== 'yellow' && danmaku.tier !== 'red') return
  mines.unshift({
    tier: danmaku.tier,
    name: danmaku.name || 'SC',
    text,
    seconds: danmaku.seconds,
    price: danmaku.price,
    sentAt: Date.now(),
    status: 'waiting',
  })
  renderMine()
}

function noteReply(text: string, start?: number, end?: number) {
  const mine = mines.find((item) => item.status === 'waiting' && item.text === text)
  if (!mine) return
  mine.status = 'replying'
  const span = Number(end) - Number(start)
  const wait = Number.isFinite(span) && span > 0 && span < 600 ? span * 1000 : 4000
  window.setTimeout(() => {
    if (mine.status === 'replying') mine.status = 'replied'
    renderMine()
  }, wait)
  renderMine()
}

function returnMine() {
  for (const item of mines) {
    if (item.status === 'waiting' || item.status === 'replying') item.status = 'returned'
  }
  renderMine()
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

function addDanmaku(event: { nickname?: string, avatarUrl?: string, text?: string, tier?: string, seconds?: number, price?: number, sentAt?: number }, source?: HTMLElement) {
  if (event.tier !== 'blue' && event.tier !== 'green' && event.tier !== 'yellow' && event.tier !== 'red') return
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
      return
    }
    if (remain != null) {
      window.setTimeout(() => {
        if (openChip === chip) closeDanmaku()
        chip.remove()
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

function addScreen(event: { nickname?: string, text: string, tier?: string }) {
  const item = document.createElement('li')
  if (event.tier === 'blue' || event.tier === 'green' || event.tier === 'yellow' || event.tier === 'red') item.dataset.tier = event.tier
  const who = document.createElement('strong')
  who.textContent = event.nickname || '玩家'
  const text = document.createElement('span')
  text.textContent = event.text
  item.append(who, text)
  const stuck = screen.scrollHeight - screen.scrollTop - screen.clientHeight < 28
  screenList.append(item)
  while (screenList.children.length > 50) screenList.firstElementChild?.remove()
  if (stuck) screen.scrollTop = screen.scrollHeight
  return item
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
  return formatDuration(Number.isFinite(seconds) ? seconds : 0).replace(/^00:/, '')
}

const hostName = document.querySelector<HTMLElement>('#host-name')!
const boot = document.querySelector<HTMLElement>('#boot')!
const bootText = boot.querySelector('p')!
const previewLiveButton = document.querySelector<HTMLButtonElement>('#preview-live')!
let previewLive = false

function showLobby(body: { status?: string, aspectRatio?: string, hostName?: string, nextStart?: string | null, replayUrl?: string | null, replays?: { url: string, startedAt?: string, title?: string, seconds?: number }[], records?: { startedAt: string, endedAt: string, seconds: number, viewers?: number, chats?: number }[] }) {
  const label = body.hostName || '主播'
  hostName.textContent = label
  const aspect = body.aspectRatio === '16:9' ? '16:9' : '9:16'
  stage.dataset.aspect = aspect
  boot.hidden = true
  const onAir = body.status === 'live' || body.status === 'starting'
  if (onAir) previewLive = false
  const resting = !onAir && !previewLive
  lobby.hidden = !resting
  studio.hidden = resting
  document.body.classList.toggle('is-resting', resting)
  nextStart.textContent = formatNextLabel(body.nextStart)
  const items = body.records || []
  const latest = items[0]
  statViewers.textContent = String(latest?.viewers || 0)
  statChats.textContent = String(latest?.chats || 0)
  statDuration.textContent = formatDuration(latest?.seconds || 0)
  recordLine.textContent = latest ? `${label} · 本场已结束` : '还没有直播记录'
  records.replaceChildren()
  recordsEmpty.hidden = true
  for (const stop of stopReplays) stop()
  stopReplays = []
  replayList.replaceChildren()
  const clips = [
    ...(body.replayUrl ? [{ url: body.replayUrl, startedAt: '', title: '', seconds: 0, kind: 'file' }] : []),
    ...((body.replays || []).map((item) => ({ url: item.url, startedAt: item.startedAt || '', title: item.title || '', seconds: item.seconds || 0, kind: 'flv' }))),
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
    video.preload = 'metadata'
    const playButton = document.createElement('button')
    playButton.type = 'button'
    playButton.className = 'replay-play'
    playButton.setAttribute('aria-label', '播放')
    playButton.textContent = '▶'
    const controls = document.createElement('div')
    controls.className = 'replay-controls'
    controls.hidden = true
    const progress = document.createElement('input')
    progress.type = 'range'
    progress.min = '0'
    progress.max = String(clip.seconds || 0)
    progress.step = '0.1'
    progress.value = '0'
    progress.setAttribute('aria-label', '播放进度')
    const clock = document.createElement('span')
    clock.textContent = replayClock(0)
    const fullscreen = document.createElement('button')
    fullscreen.type = 'button'
    fullscreen.className = 'replay-full'
    fullscreen.setAttribute('aria-label', '全屏')
    fullscreen.textContent = '全屏'
    controls.append(progress, clock, fullscreen)
    frame.append(video, playButton, controls)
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
    let scrubbing = false
    const mediaDuration = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) return video.duration
      return clip.seconds || 0
    }
    const syncProgress = () => {
      const total = mediaDuration()
      if (total > 0) progress.max = String(total)
      if (!scrubbing) progress.value = String(video.currentTime || 0)
      const shown = scrubbing ? Number(progress.value) : video.currentTime
      clock.textContent = `${replayClock(shown)} / ${replayClock(total)}`
    }
    const showPlay = () => { playButton.hidden = false }
    const hidePlay = () => { if (opened) playButton.hidden = true }
    const hideControls = () => {
      if (scrubbing) return
      controls.hidden = true
      if (document.fullscreenElement === frame) document.exitFullscreen?.()
    }
    const begin = () => {
      opened = true
      controls.hidden = false
      video.muted = false
      syncProgress()
    }
    video.addEventListener('play', () => { hidePlay(); controls.hidden = false })
    video.addEventListener('pause', () => { showPlay(); hideControls() })
    video.addEventListener('ended', () => { opened = false; showPlay(); hideControls(); syncProgress() })
    video.addEventListener('timeupdate', syncProgress)
    video.addEventListener('durationchange', syncProgress)
    video.addEventListener('click', () => { if (!video.paused) video.pause() })
    progress.addEventListener('pointerdown', () => { scrubbing = true })
    progress.addEventListener('pointerup', () => { scrubbing = false })
    progress.addEventListener('pointercancel', () => { scrubbing = false })
    progress.addEventListener('input', () => {
      video.currentTime = Number(progress.value)
      syncProgress()
    })
    fullscreen.addEventListener('click', (event) => {
      event.stopPropagation()
      const active = document.fullscreenElement
      if (active === frame) document.exitFullscreen?.()
      else frame.requestFullscreen?.()
    })
    if (clip.kind === 'flv') {
      const playback = playPlatformStream(video, clip.url, { autoplay: false, isLive: false })
      stopReplays.push(() => playback.stop())
      playButton.addEventListener('click', (event) => {
        event.stopPropagation()
        begin()
        playback.play()
      })
    } else {
      video.src = clip.url
      video.pause()
      playButton.addEventListener('click', (event) => {
        event.stopPropagation()
        begin()
        video.play().catch(() => {})
      })
    }
  }
}

previewLiveButton.addEventListener('click', () => {
  previewLive = true
  for (const stop of stopReplays) stop()
  stopReplays = []
  lobby.hidden = true
  studio.hidden = false
  document.body.classList.remove('is-resting')
})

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

unmute.addEventListener('click', () => {
  video.muted = false
  unmute.hidden = true
  video.play().catch(() => {})
})

function showCaption(event: { say?: string, hostName?: string, replyTo?: { nickname?: string, text?: string } | null, start?: number, end?: number }) {
  const say = event.say || ''
  if (!say) {
    caption.hidden = true
    return
  }
  const reply = event.replyTo?.text ? event.replyTo : null
  if (reply?.text) noteReply(reply.text, event.start, event.end)
  captionContext.hidden = !reply
  captionContext.textContent = reply ? `正在回复 · ${reply.nickname || '观众'}: ${reply.text}` : ''
  captionHost.textContent = `${event.hostName || hostName.textContent || '主播'}:`
  captionBody.textContent = say
  caption.hidden = false
}

function onRoomEvent(event: { type: string, say?: string, hostName?: string, replyTo?: { nickname?: string, text?: string } | null, start?: number, end?: number, nickname?: string, avatarUrl?: string, text?: string, tier?: string, seconds?: number, price?: number, sentAt?: number, error?: string, reason?: string, status?: string, playbackUrl?: string, count?: number, viewers?: { nickname?: string, avatarUrl?: string }[], name?: string, emoji?: string, balance?: number, currency?: string }) {
  if (event.type === 'audience') showAudience(event)
  if (event.type === 'speech') showCaption(event)
  if (event.type === 'chat') {
    const line = addScreen({ nickname: event.nickname, avatarUrl: event.avatarUrl, text: event.text || '', tier: event.tier })
    addDanmaku(event, line)
  }
  if (event.type === 'danmaku') addDanmaku(event)
  if (event.type === 'gift') {
    addScreen({ nickname: event.nickname, avatarUrl: event.avatarUrl, text: giftCaption(event.name || '') })
    if (event.emoji) floatGift(event.emoji)
  }
  if (event.type === 'danmaku.paid') {
    if (outgoing) {
      rememberMine({
        tier: event.tier || outgoing.danmaku.tier,
        seconds: Number.isInteger(event.seconds) ? event.seconds : outgoing.danmaku.seconds,
        name: event.name || outgoing.danmaku.name,
        price: Number.isInteger(event.price) ? event.price : outgoing.danmaku.price,
      }, outgoing.text)
      outgoing = null
      tierChosen = false
      chat.reset()
    }
    sending = false
    if (typeof event.balance === 'number') {
      walletRow.hidden = false
      balance.textContent = event.currency && event.currency !== 'diamonds' ? `${event.balance} ${event.currency}` : diamondLabel(event.balance)
    }
    syncSendLabel()
  }
  if (event.type === 'error') {
    sending = false
    outgoing = null
    syncSendLabel()
    if (event.error === '请先完成登录' && player) {
      showGuest()
      loginError.textContent = '登录已失效，请重新登录'
      error.textContent = ''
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
    caption.hidden = true
    returnMine()
    skipChargeConfirm = false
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
      status.textContent = event.status === 'starting' ? '正在开播' : ''
    }
    refreshLobby()?.catch(() => {})
  }
  updateComposer()
}

function connect() {
  socket?.close()
  queuedSend = false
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

function showGuest() {
  sessionStorage.removeItem(playerKey)
  player = null
  identity.hidden = true
  loginButton.hidden = false
  loginButton.disabled = false
  logoutButton.hidden = true
  gate.hidden = false
  walletRow.hidden = true
  updateComposer()
  connect()
}

function showPlayer(next: { id: string, nickname: string, avatarUrl: string, chatToken: string }) {
  player = next
  gate.hidden = true
  loginButton.hidden = true
  logoutButton.hidden = false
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

logoutButton.addEventListener('click', () => {
  loginError.textContent = ''
  showGuest()
})

window.setInterval(() => {
  const now = Date.now()
  const before = mines.length
  for (let index = mines.length - 1; index >= 0; index -= 1) {
    if (!mineStillVisible(mines[index], now)) mines.splice(index, 1)
  }
  if (!scSheet.hidden && (mines.length !== before || mines.some((item) => item.status === 'waiting'))) renderMine(now)
}, 1000)
const danmakuRow = document.querySelector<HTMLElement>('.danmaku-row')!
let danmakuRowOpen = true
function setDanmakuRowOpen(open: boolean) {
  danmakuRowOpen = open
  danmakuTrack.hidden = !open
  danmakuRow.classList.toggle('is-collapsed', !open)
  danmakuSc.textContent = open ? 'SC>' : '<SC'
  danmakuSc.setAttribute('aria-expanded', String(open))
  danmakuSc.setAttribute('aria-label', open ? '收起弹幕' : '展开弹幕')
  if (!open) closeDanmaku()
}
danmakuSc.addEventListener('click', () => setDanmakuRowOpen(!danmakuRowOpen))
input.addEventListener('input', syncSendLabel)
scButton.addEventListener('click', () => setScOpen(scSheet.hidden))
document.querySelector('#sc-close')!.addEventListener('click', () => setScOpen(false))
scSheet.addEventListener('click', (event) => event.stopPropagation())

tierSheet.addEventListener('click', (event) => {
  const card = (event.target as Element).closest<HTMLButtonElement>('.tier-card')
  if (!card) return
  for (const item of tierSheet.querySelectorAll('.tier-card')) item.classList.toggle('is-selected', item === card)
  selectedTierId = card.dataset.itemId || ''
  tierSummary.textContent = card.dataset.summary || ''
  tierChosen = true
  syncSendLabel()
  setTierOpen(false)
  input.focus()
})
document.querySelector('#tier-close')!.addEventListener('click', () => setTierOpen(false))
changeTier.addEventListener('click', () => {
  setTierOpen(true)
  loadTiers()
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
  const delivery = socket.send(JSON.stringify({
    type: 'chat',
    text,
    itemId: selectedTierId,
    idempotencyKey: crypto.randomUUID(),
  }))
  queuedSend = delivery === 'queued'
  error.textContent = queuedSend ? '连接已断开，正在重连' : ''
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
document.querySelector('#charge-cancel')!.addEventListener('click', () => {
  chargeConfirm.hidden = true
  input.focus()
})
document.querySelector('#charge-ok')!.addEventListener('click', () => {
  const text = input.value.trim()
  if (chargeSkip.checked) skipChargeConfirm = true
  chargeConfirm.hidden = true
  if (!text) return
  postChat(text)
})

window.addEventListener('beforeunload', () => stopPlayback?.())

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

await loadTiers()
const returning = await finishCallback().catch((reason) => {
  loginError.textContent = reason instanceof Error ? reason.message : 'Funloom 登录失败，请重试'
  return true
})
if (!returning) {
  const saved = storedPlayer()
  if (saved) showPlayer(saved)
  await finishRecharge()
}
if (!socket) connect()
updateComposer()
refreshLobby()?.catch(() => {})
