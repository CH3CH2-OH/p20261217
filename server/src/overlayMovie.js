import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { overlayStateAt } from './overlayState.js'
import { paintOverlayFrameAsync } from './overlayPaint.js'

const require = createRequire(import.meta.url)

function ffmpegPath() {
  try {
    return require('ffmpeg-static') || ''
  } catch {
    return ''
  }
}

function probeVideo(file) {
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) return null
  const result = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8', windowsHide: true })
  const text = `${result.stderr || ''}\n${result.stdout || ''}`
  const size = /Video:.*?\s(\d{2,5})x(\d{2,5})/.exec(text)
  const duration = /Duration:\s(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
  if (!size || !duration) return null
  const seconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
  if (!seconds) return null
  return { width: Number(size[1]), height: Number(size[2]), seconds }
}

export async function buildOverlayMovie({ videoPath, timeline, dest, avatarDir = '', tempDir = '', start = 0, duration = 0 }) {
  const ffmpeg = ffmpegPath()
  const info = probeVideo(videoPath)
  if (!ffmpeg || !info || !timeline) return false
  const fps = 10
  const from = Math.max(0, Number(start) || 0)
  const window = Number(duration) > 0 ? Number(duration) : Math.max(0.1, info.seconds - from)
  const frames = Math.max(1, Math.ceil(window * fps))
  const root = tempDir || os.tmpdir()
  fs.mkdirSync(root, { recursive: true })
  const dir = fs.mkdtempSync(path.join(root, 'live-overlay-frames-'))
  try {
    for (let index = 0; index < frames; index += 1) {
      const at = Math.round(from * 1000 + (index * 1000) / fps)
      const state = overlayStateAt(timeline, at)
      const png = await paintOverlayFrameAsync({
        width: info.width,
        height: info.height,
        state,
        avatarDir,
      })
      fs.writeFileSync(path.join(dir, `frame${String(index).padStart(5, '0')}.png`), png)
    }
    const result = spawnSync(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-framerate', String(fps),
      '-i', path.join(dir, 'frame%05d.png'),
      '-c:v', 'png',
      '-pix_fmt', 'rgba',
      dest,
    ], { encoding: 'utf8', windowsHide: true })
    return result.status === 0 && fs.existsSync(dest)
  } catch {
    return false
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
