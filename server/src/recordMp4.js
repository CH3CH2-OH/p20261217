import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { overlayPathFor, readOverlayTimeline } from './liveOverlayLog.js'
import { buildOverlayMovie } from './overlayMovie.js'

const require = createRequire(import.meta.url)
const VIDEO_EXT = new Set(['.flv', '.mp4', '.webm', '.mov'])

function ffmpegPath() {
  try {
    return require('ffmpeg-static') || ''
  } catch {
    return ''
  }
}

function looksLikeMp4(file) {
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const header = Buffer.alloc(8)
      if (fs.readSync(fd, header, 0, 8, 0) < 8) return false
      return header.toString('ascii', 4, 8) === 'ftyp'
    } finally {
      fs.closeSync(fd)
    }
  } catch {
    return false
  }
}

function walkVideos(dir, root, files) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkVideos(full, root, files)
    else if (entry.isFile() && VIDEO_EXT.has(path.extname(entry.name).toLowerCase())) {
      files.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
}

function markFont() {
  const bundled = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts', 'NotoSansSC-Regular.ttf')
  const candidates = [
    bundled,
    'C:/Windows/Fonts/simhei.ttf',
    'C:/Windows/Fonts/msyh.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf',
  ]
  return candidates.find((file) => fs.existsSync(file)) || ''
}

function filterPath(file) {
  return file.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'")
}

function drawFilter() {
  const font = markFont()
  if (!font) return ''
  return `drawtext=fontfile='${filterPath(font)}':text='AI生成':x=12:y=12:fontsize=28:fontcolor=white:shadowcolor=black@0.45:shadowx=1:shadowy=1`
}

function encodeMarkedMp4(source, dest, { overlayFile = '', mark = true } = {}) {
  const ffmpeg = ffmpegPath()
  const filter = mark ? drawFilter() : ''
  if (!ffmpeg || (mark && !filter) || !fs.existsSync(source)) return false
  if (overlayFile && !fs.existsSync(overlayFile)) return false
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', source]
  if (overlayFile) args.push('-i', overlayFile)
  if (overlayFile && filter) {
    args.push('-filter_complex', `[0:v][1:v]overlay=0:0:eof_action=repeat[base];[base]${filter}[v]`, '-map', '[v]', '-map', '0:a:0?')
  } else if (overlayFile) {
    args.push('-filter_complex', '[0:v][1:v]overlay=0:0:eof_action=repeat[v]', '-map', '[v]', '-map', '0:a:0?')
  } else {
    args.push('-map', '0:v:0', '-map', '0:a:0?', '-vf', filter)
  }
  args.push(
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-movflags', '+faststart',
    '-f', 'mp4', temp,
  )
  const result = spawnSync(ffmpeg, args, { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return false
  }
  try {
    if (fs.existsSync(dest) && path.resolve(dest) !== path.resolve(source)) fs.rmSync(dest)
    if (path.resolve(dest) === path.resolve(source)) {
      const swap = `${dest}.swap.mp4`
      fs.renameSync(temp, swap)
      fs.rmSync(dest)
      fs.renameSync(swap, dest)
    } else {
      fs.renameSync(temp, dest)
    }
  } catch {
    try { fs.rmSync(temp, { force: true }) } catch { /* 改名失败时丢掉半成品 */ }
    return false
  }
  return true
}

function sidecarState(videoPath) {
  const sidecar = overlayPathFor(videoPath)
  if (!fs.existsSync(sidecar)) return { kind: 'none' }
  const timeline = readOverlayTimeline(videoPath)
  if (!timeline) return { kind: 'bad' }
  return { kind: 'ok', timeline }
}

async function encodeWithOptionalOverlay(source, dest, { avatarDir = '', mark = true } = {}) {
  const sidecar = sidecarState(source)
  if (sidecar.kind === 'none') return encodeMarkedMp4(source, dest, { mark })
  if (sidecar.kind === 'bad') return false
  const overlayFile = `${dest}.overlay.mov`
  try {
    const built = await buildOverlayMovie({ videoPath: source, timeline: sidecar.timeline, dest: overlayFile, avatarDir })
    if (!built) return false
    return encodeMarkedMp4(source, dest, { overlayFile, mark })
  } finally {
    try { fs.rmSync(overlayFile, { force: true }) } catch { /* 临时叠层视频可以下次覆盖 */ }
  }
}

export function burnAiMark(filePath) {
  const source = path.resolve(filePath)
  if (!fs.existsSync(source)) return false
  const dest = source.toLowerCase().endsWith('.mp4') ? source : source.replace(/\.[^.]+$/, '.mp4')
  return encodeMarkedMp4(source, dest)
}

export function remuxFlvToMp4(flvPath) {
  const source = path.resolve(flvPath)
  if (!source.toLowerCase().endsWith('.flv') || !fs.existsSync(source)) return ''
  const dest = source.slice(0, -4) + '.mp4'
  return encodeMarkedMp4(source, dest) ? dest : ''
}

export async function convertFinishedFlvs({ recordDir, catalog, skipIds = [], avatarDir = '' }) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkVideos(root, root, files)
  let converted = 0
  for (const id of files) {
    if (!id.toLowerCase().endsWith('.flv') || skip.has(id)) continue
    const flv = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(flv) || fs.statSync(flv).size === 0) continue
    } catch {
      continue
    }
    const mp4Id = id.slice(0, -4) + '.mp4'
    const mp4 = path.join(root, ...mp4Id.split('/'))
    const sidecar = sidecarState(flv)
    if (sidecar.kind === 'bad') continue
    if (looksLikeMp4(mp4)) {
      if (sidecar.kind === 'ok' && !catalog.hasLiveOverlay?.(mp4Id)) {
        const mark = !catalog.hasAiMark?.(mp4Id)
        if (!await encodeWithOptionalOverlay(mp4, mp4, { avatarDir, mark })) continue
      } else if (!catalog.hasAiMark?.(mp4Id) && !burnAiMark(mp4)) continue
    } else if (sidecar.kind === 'ok') {
      if (!await encodeWithOptionalOverlay(flv, mp4, { avatarDir, mark: true })) continue
    } else if (!remuxFlvToMp4(flv)) continue
    try {
      catalog.replaceId(id, mp4Id)
      catalog.setAiMark(mp4Id)
      if (sidecar.kind === 'ok') catalog.setLiveOverlay(mp4Id)
      const overlayFrom = overlayPathFor(flv)
      const overlayTo = overlayPathFor(mp4)
      if (fs.existsSync(overlayFrom) && overlayFrom !== overlayTo && !fs.existsSync(overlayTo)) {
        fs.renameSync(overlayFrom, overlayTo)
      }
      fs.rmSync(flv)
      converted += 1
    } catch {
      /* 清单没改成就留下 FLV，回放库继续列出原文件 */
    }
  }
  return converted
}

export async function markFinishedRecordings({ recordDir, catalog, skipIds = [], avatarDir = '' }) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkVideos(root, root, files)
  let marked = 0
  for (const id of files) {
    if (skip.has(id) || id.toLowerCase().endsWith('.flv')) continue
    const source = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(source) || fs.statSync(source).size === 0) continue
    } catch {
      continue
    }
    const sidecar = sidecarState(source)
    if (sidecar.kind === 'bad') continue
    const needsOverlay = sidecar.kind === 'ok' && !catalog.hasLiveOverlay?.(id)
    const needsMark = !catalog.hasAiMark?.(id)
    if (!needsOverlay && !needsMark) continue
    const mp4Id = id.toLowerCase().endsWith('.mp4') ? id : id.replace(/\.[^.]+$/, '.mp4')
    const dest = path.join(root, ...mp4Id.split('/'))
    const ok = needsOverlay
      ? await encodeWithOptionalOverlay(source, dest, { avatarDir, mark: needsMark })
      : encodeMarkedMp4(source, dest)
    if (!ok) continue
    try {
      if (mp4Id !== id) {
        catalog.replaceId(id, mp4Id)
        fs.rmSync(source, { force: true })
      }
      catalog.setAiMark(mp4Id)
      if (needsOverlay || catalog.hasLiveOverlay?.(id)) catalog.setLiveOverlay(mp4Id)
      marked += 1
    } catch {
      /* 清单没写上就下次再补 */
    }
  }
  return marked
}
