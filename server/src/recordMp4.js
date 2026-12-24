import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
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

export function burnTempDir(projectRoot) {
  return path.join(projectRoot, 'data', 'burn-tmp')
}

let cachedEncoder = ''
let currentEncode = null

export function resetVideoEncoder() {
  cachedEncoder = ''
}

export function videoEncoder() {
  if (cachedEncoder) return cachedEncoder
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) {
    cachedEncoder = 'libx264'
    return cachedEncoder
  }
  const listed = spawnSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true })
  const text = `${listed.stdout || ''}\n${listed.stderr || ''}`
  if (!/\bh264_nvenc\b/.test(text)) {
    cachedEncoder = 'libx264'
    return cachedEncoder
  }
  const probe = path.join(os.tmpdir(), `nvenc-probe-${process.pid}.mp4`)
  const test = spawnSync(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=black:size=160x120:rate=10',
    '-t', '1', '-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '23', '-pix_fmt', 'yuv420p',
    probe,
  ], { encoding: 'utf8', windowsHide: true })
  cachedEncoder = test.status === 0 && looksLikeMp4(probe) ? 'h264_nvenc' : 'libx264'
  try { fs.rmSync(probe, { force: true }) } catch { /* 探测文件可以下次覆盖 */ }
  return cachedEncoder
}

function videoEncodeArgs() {
  if (videoEncoder() === 'h264_nvenc') return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '23', '-pix_fmt', 'yuv420p']
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p']
}

function encodeArgs(source, dest, { overlayFile = '', mark = true, start = 0, duration = 0 } = {}) {
  const filter = mark ? drawFilter() : ''
  const args = ['-y', '-hide_banner', '-loglevel', 'error']
  if (Number(start) > 0) args.push('-ss', String(start))
  args.push('-i', source)
  if (overlayFile) args.push('-i', overlayFile)
  if (Number(duration) > 0) args.push('-t', String(duration))
  if (overlayFile && filter) {
    args.push('-filter_complex', `[0:v][1:v]overlay=0:0:eof_action=repeat[base];[base]${filter}[v]`, '-map', '[v]', '-map', '0:a:0?')
  } else if (overlayFile) {
    args.push('-filter_complex', '[0:v][1:v]overlay=0:0:eof_action=repeat[v]', '-map', '[v]', '-map', '0:a:0?')
  } else if (filter) {
    args.push('-map', '0:v:0', '-map', '0:a:0?', '-vf', filter)
  } else {
    args.push('-map', '0:v:0', '-map', '0:a:0?')
  }
  args.push(...videoEncodeArgs(), '-c:a', 'aac', '-movflags', '+faststart', '-f', 'mp4', dest)
  return args
}

function finishMp4(temp, dest, source) {
  try {
    if (fs.existsSync(dest) && path.resolve(dest) !== path.resolve(source)) fs.rmSync(dest)
    if (path.resolve(dest) === path.resolve(source)) {
      const swap = `${dest}.swap.mp4`
      fs.renameSync(temp, swap)
      fs.rmSync(dest, { force: true })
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

function encodeMarkedMp4(source, dest, { overlayFile = '', mark = true } = {}) {
  const ffmpeg = ffmpegPath()
  const filter = mark ? drawFilter() : ''
  if (!ffmpeg || (mark && !filter) || !fs.existsSync(source)) return false
  if (overlayFile && !fs.existsSync(overlayFile)) return false
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const result = spawnSync(ffmpeg, encodeArgs(source, temp, { overlayFile, mark }), { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return false
  }
  return finishMp4(temp, dest, source)
}

export function stopBurnEncode() {
  if (!currentEncode) return
  currentEncode.killedByPause = true
  try { currentEncode.kill() } catch { /* 进程已经退出 */ }
}

export function encodeBurnSegment({ source, dest, start = 0, duration = 0, overlayFile = '', mark = true, tempDir = '' } = {}) {
  const ffmpeg = ffmpegPath()
  const filter = mark ? drawFilter() : ''
  if (!ffmpeg || (mark && !filter) || !source || !dest || !fs.existsSync(source)) {
    return Promise.resolve({ ok: false, killed: false })
  }
  if (overlayFile && !fs.existsSync(overlayFile)) return Promise.resolve({ ok: false, killed: false })
  if (tempDir) fs.mkdirSync(tempDir, { recursive: true })
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  return new Promise((resolve) => {
    const child = spawn(ffmpeg, encodeArgs(source, temp, { overlayFile, mark, start, duration }), { windowsHide: true })
    currentEncode = child
    let killed = false
    child.on('error', () => {
      if (currentEncode === child) currentEncode = null
      try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
      resolve({ ok: false, killed })
    })
    child.on('close', (code, signal) => {
      if (currentEncode === child) currentEncode = null
      killed = killed || child.killedByPause === true || Boolean(signal)
      if (killed || code !== 0 || !looksLikeMp4(temp)) {
        try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
        resolve({ ok: false, killed })
        return
      }
      resolve({ ok: finishMp4(temp, dest, source), killed: false })
    })
  })
}

export function concatBurnSegments({ parts, dest } = {}) {
  const ffmpeg = ffmpegPath()
  const files = Array.isArray(parts) ? parts.filter((file) => file && fs.existsSync(file)) : []
  if (!ffmpeg || !dest || !files.length) return false
  const list = `${dest}.concat.txt`
  const body = files.map((file) => `file '${path.resolve(file).replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n'
  fs.writeFileSync(list, body)
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const result = spawnSync(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', list,
    '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', temp,
  ], { encoding: 'utf8', windowsHide: true })
  try { fs.rmSync(list, { force: true }) } catch { /* 列表文件可以下次覆盖 */ }
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return false
  }
  return finishMp4(temp, dest, dest)
}

function sidecarState(videoPath) {
  const sidecar = overlayPathFor(videoPath)
  if (!fs.existsSync(sidecar)) return { kind: 'none' }
  const timeline = readOverlayTimeline(videoPath)
  if (!timeline) return { kind: 'bad' }
  return { kind: 'ok', timeline }
}

async function encodeWithOptionalOverlay(source, dest, { avatarDir = '', mark = true, tempDir = '' } = {}) {
  const sidecar = sidecarState(source)
  if (sidecar.kind === 'none') return encodeMarkedMp4(source, dest, { mark })
  if (sidecar.kind === 'bad') return false
  const overlayFile = `${dest}.overlay.mov`
  try {
    const built = await buildOverlayMovie({ videoPath: source, timeline: sidecar.timeline, dest: overlayFile, avatarDir, tempDir })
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

export function copyFlvToMp4(flvPath) {
  const source = path.resolve(flvPath)
  if (!source.toLowerCase().endsWith('.flv') || !fs.existsSync(source)) return ''
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) return ''
  const dest = source.slice(0, -4) + '.mp4'
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const result = spawnSync(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', source, '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', temp,
  ], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return ''
  }
  return finishMp4(temp, dest, source) ? dest : ''
}

export async function packFinishedFlvs({ recordDir, catalog, skipIds = [] } = {}) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkVideos(root, root, files)
  let packed = 0
  for (const id of files) {
    if (!id.toLowerCase().endsWith('.flv') || skip.has(id)) continue
    const flv = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(flv) || fs.statSync(flv).size === 0) continue
    } catch {
      continue
    }
    const mp4 = copyFlvToMp4(flv)
    if (!mp4) continue
    const mp4Id = id.slice(0, -4) + '.mp4'
    try {
      catalog.replaceId(id, mp4Id)
      const overlayFrom = overlayPathFor(flv)
      const overlayTo = overlayPathFor(mp4)
      if (fs.existsSync(overlayFrom) && overlayFrom !== overlayTo && !fs.existsSync(overlayTo)) {
        fs.renameSync(overlayFrom, overlayTo)
      }
      fs.rmSync(flv)
      packed += 1
    } catch {
      /* 清单没改成就留下 FLV */
    }
  }
  return packed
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
