import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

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

function walkFlv(dir, root, files) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFlv(full, root, files)
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.flv')) {
      files.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
}

export function remuxFlvToMp4(flvPath) {
  const source = path.resolve(flvPath)
  if (!source.toLowerCase().endsWith('.flv') || !fs.existsSync(source)) return ''
  const dest = source.slice(0, -4) + '.mp4'
  const temp = dest + '.tmp.mp4'
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) return ''
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const result = spawnSync(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', source,
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c', 'copy', '-movflags', '+faststart',
    '-f', 'mp4', temp,
  ], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return ''
  }
  try {
    fs.renameSync(temp, dest)
  } catch {
    try { fs.rmSync(temp, { force: true }) } catch { /* 改名失败时丢掉半成品 */ }
    return ''
  }
  return dest
}

export function convertFinishedFlvs({ recordDir, catalog, skipIds = [] }) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkFlv(root, root, files)
  let converted = 0
  for (const id of files) {
    if (skip.has(id)) continue
    const flv = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(flv) || fs.statSync(flv).size === 0) continue
    } catch {
      continue
    }
    const mp4Id = id.slice(0, -4) + '.mp4'
    const mp4 = path.join(root, ...mp4Id.split('/'))
    if (!looksLikeMp4(mp4) && !remuxFlvToMp4(flv)) continue
    try {
      catalog.replaceId(id, mp4Id)
      fs.rmSync(flv)
      converted += 1
    } catch {
      /* 清单没改成就留下 FLV，回放库继续列出原文件 */
    }
  }
  return converted
}
