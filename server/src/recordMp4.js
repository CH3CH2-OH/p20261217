import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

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
  const candidates = [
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

function encodeMarkedMp4(source, dest) {
  const ffmpeg = ffmpegPath()
  const filter = drawFilter()
  if (!ffmpeg || !filter || !fs.existsSync(source)) return false
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const result = spawnSync(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', source,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', filter,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-movflags', '+faststart',
    '-f', 'mp4', temp,
  ], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return false
  }
  try {
    if (fs.existsSync(dest)) fs.rmSync(dest)
    fs.renameSync(temp, dest)
  } catch {
    try { fs.rmSync(temp, { force: true }) } catch { /* 改名失败时丢掉半成品 */ }
    return false
  }
  return true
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

export function convertFinishedFlvs({ recordDir, catalog, skipIds = [] }) {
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
    if (looksLikeMp4(mp4)) {
      if (!catalog.hasAiMark?.(mp4Id) && !burnAiMark(mp4)) continue
    } else if (!remuxFlvToMp4(flv)) continue
    try {
      catalog.replaceId(id, mp4Id)
      catalog.setAiMark(mp4Id)
      fs.rmSync(flv)
      converted += 1
    } catch {
      /* 清单没改成就留下 FLV，回放库继续列出原文件 */
    }
  }
  return converted
}

export function markFinishedRecordings({ recordDir, catalog, skipIds = [] }) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkVideos(root, root, files)
  let marked = 0
  for (const id of files) {
    if (skip.has(id) || id.toLowerCase().endsWith('.flv')) continue
    if (catalog.hasAiMark?.(id)) continue
    const source = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(source) || fs.statSync(source).size === 0) continue
    } catch {
      continue
    }
    const mp4Id = id.toLowerCase().endsWith('.mp4') ? id : id.replace(/\.[^.]+$/, '.mp4')
    const dest = path.join(root, ...mp4Id.split('/'))
    if (!encodeMarkedMp4(source, dest)) continue
    try {
      if (mp4Id !== id) {
        catalog.replaceId(id, mp4Id)
        fs.rmSync(source, { force: true })
      }
      catalog.setAiMark(mp4Id)
      marked += 1
    } catch {
      /* 清单没写上就下次再补 */
    }
  }
  return marked
}
