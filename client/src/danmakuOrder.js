import { kkAmount } from './kkAmount.js'

export function danmakuSlot(prices, price) {
  const index = prices.findIndex((current) => current <= price)
  return index === -1 ? prices.length : index
}

function chipVisible(box, scrollLeft, clientWidth) {
  const viewRight = scrollLeft + clientWidth
  return box.left < viewRight && box.left + box.width > scrollLeft
}

function scrollTarget(raw, scrollLeft, maxScroll, allowBeyond) {
  const limit = allowBeyond ? Number.POSITIVE_INFINITY : Math.max(0, maxScroll)
  const target = Math.min(Math.max(0, raw), limit)
  if (Math.abs(target - scrollLeft) < 1) return null
  return target
}

export function danmakuEntry({ prices, price, boxes, scrollLeft, clientWidth, maxScroll, gap = 8, chipWidth = 36 }) {
  const slot = danmakuSlot(prices, price)
  const same = []
  prices.forEach((value, index) => {
    if (value === price) same.push(index)
  })
  if (same.length) {
    const shown = same.some((index) => boxes[index] && chipVisible(boxes[index], scrollLeft, clientWidth))
    if (shown) return { slot, scrollLeft: null, openCenter: false }
    const first = boxes[same[0]]
    return {
      slot,
      scrollLeft: scrollTarget(first.left + first.width / 2 - clientWidth / 2, scrollLeft, maxScroll, false),
      openCenter: false,
    }
  }
  const higher = prices.some((value) => value > price)
  const lower = prices.some((value) => value < price)
  if (higher && !lower) {
    const last = boxes[boxes.length - 1]
    const landingCenter = last ? last.left + last.width + gap + chipWidth / 2 : chipWidth / 2
    return {
      slot,
      scrollLeft: scrollTarget(landingCenter - clientWidth / 2, scrollLeft, maxScroll, true),
      openCenter: true,
    }
  }
  if (!prices.length) return { slot, scrollLeft: null, openCenter: false }
  let closest = prices[0]
  for (const value of prices) {
    if (Math.abs(value - price) <= Math.abs(closest - price)) closest = value
  }
  const box = boxes[prices.indexOf(closest)]
  return {
    slot,
    scrollLeft: scrollTarget(box.left + box.width / 2 - clientWidth / 2, scrollLeft, maxScroll, false),
    openCenter: false,
  }
}

const tierNames = { blue: '蓝色', green: '绿色', yellow: '黄色', red: '红色' }

export function tierChoiceCopy({ tone, price }) {
  const label = tierNames[tone] || '普通'
  const amount = `${price} KK 币`
  const colored = Boolean(tierNames[tone])
  return {
    chip: colored ? `SC ${label} · 换档` : '普通弹幕 · 换档',
    title: colored ? `确认发送${label} SC?` : '确认发送普通弹幕?',
    detail: colored
      ? `发送后先冻结 ${amount}，数字人开始读取后再扣除；未读取会在弹幕消失后退回`
      : `发送后立即扣除 ${amount}；未回复也不退回`,
    price: amount,
  }
}

export function tierDurationCopy(seconds) {
  if (!Number.isInteger(seconds) || seconds < 0) return '0 分钟'
  const minutes = Math.round((seconds / 60) * 10) / 10
  const text = Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1)
  return `${text} 分钟`
}

export const defaultDanmakuKey = 'live.funloom.defaultDanmaku'

export function defaultDanmakuCopy({ name, price }) {
  return `已选择${name}档位弹幕(${price}kk币/条)为默认弹幕，后续每次固定发送该档位弹幕`
}

export function readDefaultDanmakuId(store) {
  try {
    const value = store?.getItem?.(defaultDanmakuKey)
    return typeof value === 'string' && value ? value : ''
  } catch {
    return ''
  }
}

export function writeDefaultDanmakuId(store, itemId) {
  try {
    if (!itemId) store?.removeItem?.(defaultDanmakuKey)
    else store?.setItem?.(defaultDanmakuKey, String(itemId))
  } catch {
    /* 浏览器拒绝写入时仍可在本次打开里使用默认档位 */
  }
}

export function danmakuProgress(seconds, sentAt, now) {
  if (!Number.isInteger(seconds) || seconds <= 0) return 1
  const elapsed = (now - sentAt) / 1000
  return Math.min(1, Math.max(0, (seconds - elapsed) / seconds))
}

export function danmakuRemain(seconds, sentAt, now) {
  if (!Number.isInteger(seconds) || seconds <= 0) return null
  return Math.max(0, sentAt + seconds * 1000 - now)
}

export function danmakuDetailBox({ dockLeft, messageLeft, screenTop, dockTop }) {
  const gap = Math.max(0, messageLeft - dockLeft)
  return {
    left: gap,
    right: gap,
    top: screenTop - dockTop,
  }
}

export function danmakuFlyPoint({ chipLeft, chipTop, chipWidth, chipHeight, trackLeft, trackTop, trackRight, trackBottom, size = 16 }) {
  const rawLeft = chipWidth < 8 ? chipLeft : chipLeft + (chipWidth - size) / 2
  const rawTop = chipTop + Math.max(0, (chipHeight - size) / 2)
  const minLeft = trackLeft + 6
  const maxLeft = Math.max(minLeft, trackRight - size - 6)
  const minTop = trackTop + 4
  const maxTop = Math.max(minTop, trackBottom - size - 4)
  return {
    left: Math.min(Math.max(rawLeft, minLeft), maxLeft),
    top: Math.min(Math.max(rawTop, minTop), maxTop),
  }
}

export function danmakuDetailCopy({ tier, nickname, text, seconds, sentAt, now }) {
  const tone = tierNames[tier] || '弹幕'
  const who = String(nickname || '').trim() || '观众'
  const clock = Number.isInteger(seconds) && seconds > 0
    ? ` · ${formatRemain(seconds, sentAt, now)}`
    : ''
  return { meta: `${tone} SC · ${who}${clock}`, text: text || '' }
}

function formatRemain(seconds, sentAt, now) {
  const left = Math.max(0, seconds - Math.floor((now - sentAt) / 1000))
  const minutes = String(Math.floor(left / 60)).padStart(2, '0')
  const secs = String(left % 60).padStart(2, '0')
  return `${minutes}:${secs}`
}

export function mineCanDelete(item) {
  return item?.status === 'replied'
}

export function minePage(items, page, size = 4) {
  const list = Array.isArray(items) ? items : []
  const pageSize = Number.isInteger(size) && size > 0 ? size : 4
  const pages = Math.max(1, Math.ceil(list.length / pageSize))
  const current = Math.min(Math.max(0, Number.isInteger(page) ? page : 0), pages - 1)
  const start = current * pageSize
  return { items: list.slice(start, start + pageSize), page: current, pages, total: list.length }
}

export function mineStillVisible(item, now) {
  if (item?.status === 'returned' || item?.status === 'replied') return true
  const seconds = item?.seconds
  if (!Number.isInteger(seconds) || seconds <= 0) return true
  return now < item.sentAt + seconds * 1000
}

export function mineCardCopy(item, now) {
  const tone = tierNames[item.tier]
  const label = tone ? `${tone} SC` : '普通弹幕'
  const text = item.text || ''
  if (item.status === 'replying') return { meta: `${label} · 正在回复`, text }
  if (item.status === 'replied') return { meta: `${label} · 已回复`, text }
  if (!tone) return { meta: `${label} · 未回复`, text }
  if (item.status === 'returned') return { meta: `${label} · 已退回`, text }
  const seconds = Number.isInteger(item.seconds) ? item.seconds : 0
  const left = Math.max(0, seconds - Math.floor((now - item.sentAt) / 1000))
  const clock = seconds > 0 ? ` · ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : ''
  return { meta: `${label} · 待回复${clock}`, text }
}

export function danmakuPrice(eventPrice, catalogPrices) {
  const sent = kkAmount(eventPrice)
  if (sent !== null) return sent
  const prices = (Array.isArray(catalogPrices) ? catalogPrices : []).map((value) => kkAmount(value)).filter((value) => value !== null)
  return prices.length === 1 ? prices[0] : 0
}
