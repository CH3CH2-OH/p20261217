import { diamondLabel, giftCaption } from './giftCopy.js'
import { reportedLine } from './reportCopy.js'
import { danmakuRemain, defaultDanmakuCopy, minePage, readDefaultDanmakuId, tierChoiceCopy, writeDefaultDanmakuId } from './danmakuOrder.js'
import { playPlatformStream } from './livePlayer.js'
import { liveSoundNeedsTap, openLiveSound, unlockLiveSound } from './liveSound.js'
import { createHostSpeechSync } from './hostSpeechSync.js'

const phone = document.querySelector<HTMLElement>('.role-phone')!
const progress = document.querySelector<HTMLElement>('#role-test-progress')!
const progressNow = document.querySelector<HTMLElement>('#role-test-progress-now')!
const progressList = document.querySelector<HTMLOListElement>('#role-test-progress-list')!
const embed = document.querySelector<HTMLElement>('#role-test-live')!
const stage = document.querySelector<HTMLElement>('#rt-stage')!
const video = document.querySelector<HTMLVideoElement>('#rt-video')!
const hostName = document.querySelector<HTMLElement>('#rt-host-name')!
const caption = document.querySelector<HTMLElement>('#rt-caption')!
const captionHost = document.querySelector<HTMLElement>('#rt-caption-host')!
const captionBody = document.querySelector<HTMLElement>('#rt-caption-body')!
const hostSpeech = createHostSpeechSync({ video: () => video })
let queuedCaption = ''
const gifts = document.querySelector<HTMLElement>('#rt-gifts')!
const giftsStatus = document.querySelector<HTMLElement>('#rt-gifts-status')!
const balance = document.querySelector<HTMLElement>('#rt-balance')!
const screenList = document.querySelector<HTMLElement>('#rt-screen-list')!
const reportChip = document.querySelector<HTMLButtonElement>('#rt-report-chip')!
const reportSheet = document.querySelector<HTMLElement>('#rt-report-sheet')!
const reportTarget = document.querySelector<HTMLElement>('#rt-report-target')!
const reportReason = document.querySelector<HTMLTextAreaElement>('#rt-report-reason')!
const reportError = document.querySelector<HTMLElement>('#rt-report-error')!
const reportToast = document.querySelector<HTMLElement>('#rt-report-toast')!
let reportLine: HTMLElement | null = null
let reportToastTimer = 0
const track = document.querySelector<HTMLElement>('#rt-danmaku-track')!
const detail = document.querySelector<HTMLElement>('#rt-danmaku-detail')!
const detailMeta = document.querySelector<HTMLElement>('#rt-danmaku-detail-meta')!
const detailText = document.querySelector<HTMLElement>('#rt-danmaku-detail-text')!
const chat = document.querySelector<HTMLFormElement>('#rt-chat')!
const input = chat.querySelector('input')!
const send = document.querySelector<HTMLButtonElement>('#rt-send')!
const error = document.querySelector<HTMLElement>('#rt-error')!
const tierSheet = document.querySelector<HTMLElement>('#rt-tier-sheet')!
const tierGrid = document.querySelector<HTMLElement>('#rt-tier-grid')!
const tierSummary = document.querySelector<HTMLElement>('#rt-tier-summary')!
const tierEmpty = document.querySelector<HTMLElement>('#rt-tier-empty')!
const sendPrice = document.querySelector<HTMLElement>('#rt-send-price')!
const tierPicked = document.querySelector<HTMLElement>('#rt-tier-picked')!
const changeTier = document.querySelector<HTMLButtonElement>('#rt-change-tier')!
const tierDefaultToast = document.querySelector<HTMLElement>('#rt-tier-default-toast')!
const watchToast = document.querySelector<HTMLElement>('#rt-watch-toast')!
let tierDefaultToastTimer = 0
let watchToastTimer = 0
let watchToastLeaveTimer = 0
const watchToastQueue: string[] = []
let watchToastBusy = false
const chargeConfirm = document.querySelector<HTMLElement>('#rt-charge-confirm')!
const chargeTitle = document.querySelector<HTMLElement>('#rt-charge-title')!
const chargeDetail = document.querySelector<HTMLElement>('#rt-charge-detail')!
const chargeSkip = document.querySelector<HTMLInputElement>('#rt-charge-skip')!
const mineList = document.querySelector<HTMLElement>('#rt-mine-list')!
const mineEmpty = document.querySelector<HTMLElement>('#rt-mine-empty')!
const minePager = document.querySelector<HTMLElement>('#rt-mine-pager')!
const minePrev = document.querySelector<HTMLButtonElement>('#rt-mine-prev')!
const mineNext = document.querySelector<HTMLButtonElement>('#rt-mine-next')!
const minePageLabel = document.querySelector<HTMLElement>('#rt-mine-page')!
const scSheet = document.querySelector<HTMLElement>('#rt-sc-sheet')!
let minePageIndex = 0
const soundUnlock = unlockLiveSound(video, document)
const danmakuSc = document.querySelector<HTMLButtonElement>('#rt-danmaku-sc')!
const danmakuRow = document.querySelector<HTMLElement>('.watch-embed .danmaku-row')!

type Product = { itemId: string, name: string, exchangePrice: number, seconds?: number, emoji?: string }
type ChatLine = { id?: string, nickname?: string, text?: string, tier?: string, price?: number, seconds?: number, sentAt?: number, from?: string }
type MineLine = { name: string, text: string, tier: string }

let products: Product[] = []
let selected: Product | null = null
let selectedTierId = ''
let tierChosen = false
let skipChargeConfirm = false
let seen = new Set<string>()
let stopPlayback: (() => void) | null = null
let poll = 0
let pictureWait: ((error?: Error) => void) | null = null
const mines: MineLine[] = []
type StageLine = { text?: string }

export function showRoleTestProgress(state: { stage?: string, stages?: StageLine[] } = {}) {
  const stages = Array.isArray(state.stages) ? state.stages : []
  progress.hidden = false
  phone.classList.add('is-starting')
  progressNow.textContent = state.stage || stages.at(-1)?.text || '正在开始测试'
  progressList.replaceChildren(...stages.map((item) => {
    const line = document.createElement('li')
    line.textContent = item.text || ''
    return line
  }))
}

export function hideRoleTestProgress() {
  progress.hidden = true
  phone.classList.remove('is-starting')
}

export function fitRolePhone(target = phone) {
  if (!target.clientWidth) return
  const scale = target.clientWidth / 420
  target.style.setProperty('--phone-scale', String(scale))
  embed.scrollTop = 0
  embed.scrollLeft = 0
}

function tierTone(name: string) {
  if (name.includes('蓝')) return 'blue'
  if (name.includes('绿')) return 'green'
  if (name.includes('黄')) return 'yellow'
  if (name.includes('红')) return 'red'
  return 'plain'
}

function hideReportChip() {
  reportLine?.classList.remove('is-reporting')
  reportLine = null
  reportChip.hidden = true
  screenList.parentElement?.after(reportChip)
}

function closeReportSheet() {
  reportSheet.hidden = true
  reportError.textContent = ''
  reportReason.value = ''
}

function showWatchToast(message: string) {
  if (!message) return
  watchToastQueue.push(message)
  if (!watchToastBusy) pumpWatchToast()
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

function showReportToast() {
  showWatchToast('✓ 举报已提交')
}

function addScreen(nickname: string, text: string, tier = '', id = '', kind = 'chat', from = 'viewer') {
  const item = document.createElement('li')
  if (id) item.dataset.id = id
  item.dataset.kind = kind
  item.dataset.from = from === 'character' ? 'character' : 'viewer'
  item.dataset.nickname = nickname
  item.dataset.text = text
  if (tier === 'blue' || tier === 'green' || tier === 'yellow' || tier === 'red') item.dataset.tier = tier
  const who = document.createElement('strong')
  who.textContent = nickname
  const body = document.createElement('span')
  body.textContent = text
  item.append(who, body)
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
}

function floatGift(symbol: string) {
  const gift = document.createElement('span')
  gift.className = 'gift-float'
  gift.textContent = symbol
  gift.setAttribute('aria-hidden', 'true')
  gift.style.setProperty('--gift-rise', `-${Math.max(140, stage.clientHeight - 88)}px`)
  stage.append(gift)
  gift.addEventListener('animationend', () => gift.remove())
}

function renderMine() {
  const view = minePage(mines, minePageIndex)
  minePageIndex = view.page
  mineList.replaceChildren()
  mineEmpty.hidden = mines.length > 0
  minePager.hidden = view.pages <= 1
  minePrev.disabled = view.page <= 0
  mineNext.disabled = view.page >= view.pages - 1
  minePageLabel.textContent = `${view.page + 1}/${view.pages}`
  for (const item of view.items) {
    const card = document.createElement('article')
    card.className = 'mine-card'
    card.dataset.tier = item.tier
    const heading = document.createElement('p')
    heading.textContent = item.name
    const body = document.createElement('p')
    body.textContent = item.text
    card.append(heading, body)
    mineList.append(card)
  }
}

function showTierDefaultToast(item: Product) {
  showWatchToast(defaultDanmakuCopy({ name: item.name, price: item.exchangePrice }))
}

function showChatError(reason: unknown) {
  const message = reason instanceof Error ? reason.message : '弹幕发送失败，请重试'
  if (message === '当前没有直播') {
    error.textContent = ''
    showWatchToast('当前没有直播')
    return
  }
  error.textContent = message
}

function applyDefaultDanmaku() {
  if (tierChosen && selected) return true
  const item = products.find((entry) => entry.itemId === readDefaultDanmakuId(localStorage)) || null
  if (!item) return false
  selected = item
  selectedTierId = item.itemId
  tierChosen = true
  syncSendLabel()
  return true
}

function releaseChosenTier() {
  tierChosen = false
  selected = null
  if (!applyDefaultDanmaku()) syncSendLabel()
}

function renderTiers() {
  const current = products.find((item) => item.itemId === selectedTierId) || products[0]
  selectedTierId = current?.itemId || ''
  tierSummary.textContent = current ? `${current.name} · ${diamondLabel(current.exchangePrice)}` : ''
  tierEmpty.hidden = products.length > 0
  const defaultId = readDefaultDanmakuId(localStorage)
  tierGrid.replaceChildren()
  for (const item of products) {
    const card = document.createElement('div')
    card.className = 'tier-card'
    card.dataset.tier = tierTone(item.name)
    card.dataset.itemId = item.itemId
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
    duration.textContent = `${Number.isInteger(item.seconds) ? item.seconds : 0} 秒`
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
}

function syncSendLabel() {
  if (!tierChosen || !selected) {
    send.textContent = '选档'
    sendPrice.hidden = true
    tierPicked.hidden = true
    delete chat.dataset.tier
    return
  }
  const copy = tierChoiceCopy({ tone: tierTone(selected.name), price: selected.exchangePrice })
  send.textContent = '发送'
  changeTier.textContent = copy.chip
  sendPrice.hidden = false
  sendPrice.textContent = copy.price
  tierPicked.hidden = false
  chat.dataset.tier = tierTone(selected.name)
}

function chooseTier(item: Product) {
  selected = item
  selectedTierId = item.itemId
  tierChosen = true
  syncSendLabel()
  tierSheet.hidden = true
}

async function loadProducts() {
  const response = await fetch('/api/products')
  const body = await response.json().catch(() => ({}))
  products = Array.isArray(body.items) ? body.items : []
  gifts.replaceChildren()
  for (const item of products) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.itemId = item.itemId
    const emoji = document.createElement('span')
    emoji.textContent = item.emoji || '🎁'
    const name = document.createElement('span')
    name.className = 'gift-name'
    name.textContent = item.name
    const price = document.createElement('span')
    price.className = 'gift-price'
    price.textContent = diamondLabel(item.exchangePrice)
    button.append(emoji, name, price)
    gifts.append(button)
  }
  renderTiers()
  applyDefaultDanmaku()
}

function roleTestFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('authorization', `Bearer ${sessionStorage.getItem('live.admin.session') || ''}`)
  return fetch(path, { ...init, headers })
}

function addDanmaku(line: ChatLine) {
  if (line.from === 'character') return
  if (!line.tier) return
  const chip = document.createElement('button')
  chip.type = 'button'
  chip.className = 'danmaku-chip'
  chip.dataset.tier = line.tier
  chip.dataset.nickname = line.nickname || '测试'
  chip.dataset.text = line.text || ''
  const face = document.createElement('span')
  face.className = 'danmaku-face'
  face.textContent = (line.nickname || '测试').slice(0, 1)
  chip.append(face)
  track.append(chip)
  const remain = danmakuRemain(Number(line.seconds) || 0, Number(line.sentAt) || Date.now(), Date.now())
  if (remain) window.setTimeout(() => chip.remove(), remain)
}

export async function paintRoleTestRoom() {
  const response = await roleTestFetch('/api/admin/role-test')
  const state = await response.json().catch(() => ({}))
  const nextCaption = state.caption || ''
  if (nextCaption !== queuedCaption) {
    queuedCaption = nextCaption
    hostSpeech.delay(() => {
      caption.hidden = !nextCaption
      captionHost.textContent = `${state.hostName || hostName.textContent || '主播'}:`
      captionBody.textContent = nextCaption
    })
  }
  for (const line of (state.chats || []) as ChatLine[]) {
    const key = `${line.sentAt || ''}:${line.nickname || ''}:${line.text || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    const show = () => {
      addScreen(line.nickname || '测试', line.text || '', line.tier || '', line.id || '', 'chat', line.from || 'viewer')
      if (line.from !== 'character') addDanmaku(line)
    }
    if (line.from === 'character') hostSpeech.delay(show)
    else show()
  }
}

async function postChat(text: string) {
  const tone = selected ? tierTone(selected.name) : ''
  const response = await roleTestFetch('/api/admin/role-test/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      tier: tone === 'plain' ? '' : tone,
      seconds: selected?.seconds || 0,
      price: selected?.exchangePrice || 0,
    }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || '弹幕发送失败，请重试')
  const mineTier = tone === 'blue' || tone === 'green' || tone === 'yellow' || tone === 'red' ? tone : 'plain'
  mines.unshift({ name: selected?.name || (mineTier === 'plain' ? '普通弹幕' : 'SC'), text, tier: mineTier })
  minePageIndex = 0
  renderMine()
  input.value = ''
  releaseChosenTier()
  syncSendLabel()
  error.textContent = ''
  await paintRoleTestRoom()
}

export async function startRoleTestRoom(start: { hostName: string, aspectRatio: string, playbackUrl: string, stages?: StageLine[] }) {
  const stages = [...(start.stages || []), { text: '正在加载画面' }]
  showRoleTestProgress({ stage: '正在加载画面', stages })
  fitRolePhone()
  hostName.textContent = start.hostName || '主播'
  stage.dataset.aspect = start.aspectRatio === '16:9' ? '16:9' : '9:16'
  balance.textContent = diamondLabel(0)
  giftsStatus.hidden = true
  skipChargeConfirm = false
  seen = new Set()
  queuedCaption = ''
  hostSpeech.reset()
  mines.splice(0, mines.length)
  minePageIndex = 0
  renderMine()
  screenList.replaceChildren()
  hideReportChip()
  closeReportSheet()
  reportToast.hidden = true
  track.replaceChildren()
  caption.hidden = true
  captionBody.textContent = ''
  detail.hidden = true
  input.disabled = false
  input.placeholder = '说点什么…'
  input.value = ''
  tierChosen = false
  selected = null
  selectedTierId = ''
  syncSendLabel()
  chargeConfirm.hidden = true
  tierSheet.hidden = true
  scSheet.hidden = true
  await loadProducts()
  applyDefaultDanmaku()
  if (!start.playbackUrl) throw new Error('测试画面地址缺失')
  phone.classList.add('is-live')
  embed.hidden = false
  embed.scrollTop = 0
  embed.scrollLeft = 0
  fitRolePhone()
  showRoleTestProgress({ stage: '正在加载画面', stages })
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => pictureWait?.(new Error('画面加载超时')), 25000)
    const watch = window.setInterval(() => {
      roleTestFetch('/api/admin/role-test').then((response) => response.json()).then((state) => {
        if (state.status !== 'live' && state.status !== 'starting') pictureWait?.(new Error('测试画面已结束'))
      }).catch(() => {})
    }, 500)
    pictureWait = (error) => {
      pictureWait = null
      window.clearTimeout(timer)
      window.clearInterval(watch)
      if (error) reject(error)
      else resolve()
    }
    let soundTried = false
    const playback = playPlatformStream(video, start.playbackUrl, {
      onPlaying() {
        pictureWait?.()
        if (soundTried) return
        soundTried = true
        if (liveSoundNeedsTap()) {
          video.muted = true
          soundUnlock.arm()
          return
        }
        void openLiveSound(video).then((opened: boolean) => {
          if (opened && video.muted === false && video.paused === false) soundUnlock.disarm()
          else soundUnlock.arm()
        })
      },
    })
    stopPlayback = () => playback.stop()
    if (!playback.supported) pictureWait?.(new Error('当前浏览器不能播放平台转发的直播流'))
  })
  hideRoleTestProgress()
  await paintRoleTestRoom()
  window.clearInterval(poll)
  poll = window.setInterval(() => { paintRoleTestRoom().catch(() => {}) }, 1000)
}

export function pauseRoleTestRoom() {
  window.clearInterval(poll)
}

export function resumeRoleTestRoom() {
  if (embed.hidden) return
  window.clearInterval(poll)
  poll = window.setInterval(() => { paintRoleTestRoom().catch(() => {}) }, 1000)
}

export function stopRoleTestRoom() {
  window.clearInterval(poll)
  pictureWait?.(new Error('测试已停止'))
  pictureWait = null
  stopPlayback?.()
  stopPlayback = null
  hostSpeech.reset()
  queuedCaption = ''
  soundUnlock.disarm()
  video.muted = true
  video.removeAttribute('src')
  embed.hidden = true
  embed.scrollTop = 0
  embed.scrollLeft = 0
  phone.classList.remove('is-live')
  hideRoleTestProgress()
  chargeConfirm.hidden = true
  tierSheet.hidden = true
  scSheet.hidden = true
  hideReportChip()
  closeReportSheet()
  reportToast.hidden = true
}

gifts.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button')
  const item = products.find((entry) => entry.itemId === button?.dataset.itemId)
  if (!item) return
  floatGift(item.emoji || '🎁')
  addScreen('测试', giftCaption(item.name), '', '', 'gift')
})

document.querySelector('#rt-recharge')!.addEventListener('click', () => {
  giftsStatus.hidden = false
  giftsStatus.textContent = '测试充值完成'
  balance.textContent = diamondLabel(0)
})

chat.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!tierChosen) {
    renderTiers()
    tierSheet.hidden = false
    return
  }
  const text = input.value.trim()
  if (!text) return
  if (!skipChargeConfirm && selected) {
    const copy = tierChoiceCopy({ tone: tierTone(selected.name), price: selected.exchangePrice })
    chargeTitle.textContent = copy.title
    chargeDetail.textContent = copy.detail
    chargeSkip.checked = false
    chargeConfirm.hidden = false
    return
  }
  postChat(text).catch(showChatError)
})

tierGrid.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  if (target.closest('.tier-default')) return
  const card = target.closest<HTMLElement>('.tier-card')
  const item = products.find((entry) => entry.itemId === card?.dataset.itemId)
  if (item) chooseTier(item)
})
tierGrid.addEventListener('change', (event) => {
  const box = event.target as HTMLInputElement
  if (box.type !== 'checkbox' || !box.closest('.tier-default')) return
  const item = products.find((entry) => entry.itemId === box.dataset.itemId)
  if (!item) return
  if (!box.checked) {
    writeDefaultDanmakuId(localStorage, '')
    tierChosen = false
    selected = null
    syncSendLabel()
    return
  }
  writeDefaultDanmakuId(localStorage, item.itemId)
  for (const other of tierGrid.querySelectorAll<HTMLInputElement>('.tier-default input')) other.checked = other === box
  chooseTier(item)
  showTierDefaultToast(item)
})
document.querySelector('#rt-tier-close')!.addEventListener('click', () => { tierSheet.hidden = true })
document.querySelector('#rt-change-tier')!.addEventListener('click', () => {
  renderTiers()
  tierSheet.hidden = false
})
document.querySelector('#rt-charge-cancel')!.addEventListener('click', () => { chargeConfirm.hidden = true })
document.querySelector('#rt-charge-ok')!.addEventListener('click', () => {
  if (chargeSkip.checked) skipChargeConfirm = true
  chargeConfirm.hidden = true
  const text = input.value.trim()
  if (text) postChat(text).catch(showChatError)
})
document.querySelector('#rt-sc')!.addEventListener('click', () => {
  scSheet.hidden = !scSheet.hidden
  if (!scSheet.hidden) {
    minePageIndex = 0
    renderMine()
  }
})
document.querySelector('#rt-sc-close')!.addEventListener('click', () => { scSheet.hidden = true })
minePrev.addEventListener('click', () => {
  minePageIndex -= 1
  renderMine()
})
mineNext.addEventListener('click', () => {
  minePageIndex += 1
  renderMine()
})
danmakuSc.addEventListener('click', () => {
  const open = track.hidden
  track.hidden = !open
  danmakuRow.classList.toggle('is-collapsed', !open)
  danmakuSc.textContent = open ? 'SC>' : '<SC'
  danmakuSc.setAttribute('aria-expanded', String(open))
  danmakuSc.setAttribute('aria-label', open ? '收起弹幕' : '展开弹幕')
})
screenList.addEventListener('click', (event) => {
  const chip = (event.target as Element).closest('#rt-report-chip')
  if (chip) {
    event.stopPropagation()
    if (!reportLine) return
    reportTarget.textContent = reportedLine(reportLine.dataset.nickname || '玩家', reportLine.dataset.text || '')
    reportReason.value = ''
    reportError.textContent = ''
    hideReportChip()
    reportSheet.hidden = false
    reportReason.focus()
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
document.querySelector('#rt-report-close')!.addEventListener('click', () => closeReportSheet())
document.querySelector('#rt-report-submit')!.addEventListener('click', () => {
  if (!reportReason.value.trim()) {
    reportError.textContent = '请填写举报理由'
    return
  }
  closeReportSheet()
  showReportToast()
})

track.addEventListener('click', (event) => {
  const chip = (event.target as HTMLElement).closest<HTMLElement>('.danmaku-chip')
  if (!chip) return
  detail.hidden = false
  detail.dataset.tier = chip.dataset.tier || ''
  detailMeta.textContent = chip.dataset.nickname || '测试'
  detailText.textContent = chip.dataset.text || ''
})

fitRolePhone()
window.addEventListener('resize', () => fitRolePhone())
new ResizeObserver(() => fitRolePhone()).observe(phone)
