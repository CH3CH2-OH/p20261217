import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'

const FONT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts', 'NotoSansSC-Regular.ttf')
const FONT_NAME = 'LiveOverlay'
if (fs.existsSync(FONT_FILE)) GlobalFonts.registerFromPath(FONT_FILE, FONT_NAME)

const TIER_FILL = { blue: '#2563eb', green: '#059669', yellow: '#d97706', red: '#db2777' }
const TIER_RING = { blue: '#60a5fa', green: '#34d399', yellow: '#fbbf24', red: '#f472b6' }
const FLY_BORDER = { blue: '#93c5fd', green: '#6ee7b7', yellow: '#fcd34d', red: '#f9a8d4' }

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function avatarFile(avatarDir, avatarUrl) {
  const name = String(avatarUrl || '').replace(/^\/media\/avatars\//, '')
  if (!avatarDir || !name || name.includes('..') || name.includes('/') || name.includes('\\')) return ''
  const file = path.join(avatarDir, name)
  return fs.existsSync(file) ? file : ''
}

function wrapText(ctx, text, maxWidth) {
  const chars = [...String(text || '')]
  const lines = []
  let current = ''
  for (const char of chars) {
    const next = current + char
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current)
      current = char
    } else current = next
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

export function paintOverlayFrame({ width, height, state, avatarDir = '' }) {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, width, height)
  const scale = width / 390
  const font = (size, weight = 700) => `${weight} ${Math.max(10, size * scale)}px "${FONT_NAME}"`
  ctx.textBaseline = 'top'

  if (state?.caption?.say) {
    const left = 16 * scale
    const top = 78 * scale
    const boxWidth = width - 32 * scale
    ctx.font = font(15)
    const context = state.caption.replyTo?.text
      ? `正在回复 · ${state.caption.replyTo.nickname || '观众'}: ${state.caption.replyTo.text}`
      : ''
    const body = `${state.caption.hostName || '主播'}: ${state.caption.say}`
    const contextLines = context ? wrapText(ctx, context, boxWidth - 32 * scale) : []
    const bodyLines = wrapText(ctx, body, boxWidth - 32 * scale)
    const lineH = 15 * scale * 1.45
    const boxHeight = 28 * scale + (contextLines.length + bodyLines.length) * lineH
    ctx.fillStyle = 'rgba(36, 34, 48, 0.86)'
    roundRect(ctx, left, top, boxWidth, boxHeight, 18 * scale)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    let y = top + 14 * scale
    for (const line of contextLines) {
      ctx.fillText(line, left + 16 * scale, y)
      y += lineH
    }
    if (contextLines.length) y += 4 * scale
    for (const line of bodyLines) {
      ctx.fillText(line, left + 16 * scale, y)
      y += lineH
    }
  }

  const screenH = (6 * 22 + 5 * 4) * scale
  const screenBottom = height - 16 * scale
  const screenTop = screenBottom - screenH
  const lines = Array.isArray(state?.screen) ? state.screen.slice(-6) : []
  ctx.font = font(16, 400)
  let lineY = screenBottom - lines.length * 26 * scale
  const lineBoxes = []
  for (const line of lines) {
    const label = `${line.nickname || '玩家'} ${line.text || ''}`.trim()
    const textWidth = Math.min(width - 24 * scale, ctx.measureText(label).width + (line.tier ? 12 * scale : 0))
    if (line.tier && TIER_FILL[line.tier]) {
      ctx.fillStyle = TIER_FILL[line.tier]
      roundRect(ctx, 12 * scale, lineY, textWidth, 22 * scale, 6 * scale)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, 18 * scale, lineY)
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.8)'
      ctx.fillText(label, 13 * scale, lineY + 1 * scale)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, 12 * scale, lineY)
    }
    lineBoxes.push({ id: line.id, x: 12 * scale, y: lineY, w: textWidth, h: 22 * scale, tier: line.tier })
    lineY += 26 * scale
  }

  const chips = Array.isArray(state?.danmaku) ? state.danmaku : []
  const barH = 61 * scale
  const barTop = screenTop - 10 * scale - barH
  if (chips.length) {
    ctx.fillStyle = '#252637'
    roundRect(ctx, 12 * scale, barTop, width - 24 * scale, barH, 12 * scale)
    ctx.fill()
    chips.slice(0, 8).forEach((chip, index) => {
      const size = 40 * scale
      const x = 22 * scale + index * (size + 8 * scale)
      const y = barTop + (barH - size) / 2
      const progress = chip.seconds > 0 && chip.remain != null ? Math.max(0, Math.min(1, chip.remain / (chip.seconds * 1000))) : 1
      ctx.beginPath()
      ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255,255,255,0.16)'
      ctx.fill()
      ctx.beginPath()
      ctx.strokeStyle = TIER_RING[chip.tier] || '#94a3b8'
      ctx.lineWidth = 3 * scale
      ctx.arc(x + size / 2, y + size / 2, size / 2 - 1.5 * scale, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x + size / 2, y + size / 2, 15 * scale, 0, Math.PI * 2)
      ctx.fillStyle = '#3a3d4e'
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = font(13)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText((chip.nickname || '观').slice(0, 1), x + size / 2, y + size / 2)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
    })
  }

  if (state?.fly) {
    const source = lineBoxes.find((box) => box.id === state.fly.id) || lineBoxes.at(-1)
    const chipIndex = Math.max(0, chips.findIndex((chip) => chip.id === state.fly.id))
    const size = 40 * scale
    const destX = 22 * scale + chipIndex * (size + 8 * scale) + size / 2
    const destY = barTop + barH / 2
    const fromX = source ? source.x + source.w / 2 : width / 2
    const fromY = source ? source.y + source.h / 2 : screenTop
    const t = Math.max(0, Math.min(1, Number(state.fly.progress) || 0))
    const x = fromX + (destX - fromX) * t
    const y = fromY + (destY - fromY) * t
    const w = (source?.w || 80 * scale) * (1 - t) + 16 * scale * t
    const h = (source?.h || 22 * scale) * (1 - t) + 16 * scale * t
    ctx.fillStyle = TIER_FILL[state.fly.tier] || '#2563eb'
    roundRect(ctx, x - w / 2, y - h / 2, w, h, t > 0.6 ? h / 2 : 6 * scale)
    ctx.fill()
    if (t > 0.2) {
      ctx.strokeStyle = FLY_BORDER[state.fly.tier] || '#93c5fd'
      ctx.lineWidth = 2 * scale
      ctx.stroke()
    }
  }

  return canvas.toBuffer('image/png')
}

export async function paintOverlayFrameAsync(options) {
  const png = paintOverlayFrame(options)
  const chips = Array.isArray(options?.state?.danmaku) ? options.state.danmaku : []
  if (!chips.some((chip) => avatarFile(options.avatarDir, chip.avatarUrl))) return png
  const image = await loadImage(png)
  const canvas = createCanvas(options.width, options.height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const scale = options.width / 390
  const screenH = (6 * 22 + 5 * 4) * scale
  const screenTop = options.height - 16 * scale - screenH
  const barH = 61 * scale
  const barTop = screenTop - 10 * scale - barH
  for (const [index, chip] of chips.slice(0, 8).entries()) {
    const file = avatarFile(options.avatarDir, chip.avatarUrl)
    if (!file) continue
    try {
      const face = await loadImage(file)
      const size = 40 * scale
      const x = 22 * scale + index * (size + 8 * scale)
      const y = barTop + (barH - size) / 2
      ctx.save()
      ctx.beginPath()
      ctx.arc(x + size / 2, y + size / 2, 15 * scale, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(face, x + 5 * scale, y + 5 * scale, 30 * scale, 30 * scale)
      ctx.restore()
    } catch {
      /* 头像读失败时保留昵称首字 */
    }
  }
  return canvas.toBuffer('image/png')
}
