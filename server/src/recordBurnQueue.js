import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { overlayPathFor, readOverlayTimeline } from './liveOverlayLog.js'
import { buildOverlayMovie } from './overlayMovie.js'
import { concatBurnSegments, encodeBurnSegment, stopBurnEncode } from './recordMp4.js'

const require = createRequire(import.meta.url)
const SEGMENT_SECONDS = 10

function ffmpegPath() {
  try {
    return require('ffmpeg-static') || ''
  } catch {
    return ''
  }
}

function probeSeconds(file) {
  const ffmpeg = ffmpegPath()
  if (!ffmpeg || !file || !fs.existsSync(file)) return 0
  const result = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8', windowsHide: true })
  const text = `${result.stderr || ''}\n${result.stdout || ''}`
  const duration = /Duration:\s(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
  if (!duration) return 0
  return Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
}

function workDirFor(tempDir, id) {
  return path.join(tempDir, String(id || '').replace(/[\\/]/g, '_'))
}

function layersFor(catalog, id) {
  const full = catalog.fileForAdmin(id)
  if (full && fs.existsSync(overlayPathFor(full)) && readOverlayTimeline(full)) {
    return ['AI生成', '主播回复', '公屏', 'SC弹幕']
  }
  return ['AI生成']
}

export function createRecordBurnQueue({
  file,
  catalog,
  recordDir,
  avatarDir = '',
  tempDir,
  allowed = () => false,
  burnClip = null,
} = {}) {
  let paused = false
  let current = ''
  let running = false
  let runPromise = null
  let items = []
  const resumeWaiters = []
  const idleWaiters = []

  function persist() {
    writeJsonAtomic(file, { paused, current, items })
  }

  function load() {
    const saved = readJson(file, { paused: false, current: '', items: [] })
    paused = saved.paused === true
    current = typeof saved.current === 'string' ? saved.current : ''
    items = Array.isArray(saved.items) ? saved.items.filter((item) => item && typeof item.id === 'string') : []
    let changed = false
    for (const item of items) {
      if (item.status === 'burning') {
        item.status = 'paused'
        paused = true
        changed = true
      }
    }
    if (changed) persist()
  }

  load()

  function itemFor(id) {
    return items.find((item) => item.id === id)
  }

  function notifyIdle() {
    const waiters = idleWaiters.splice(0)
    for (const resolve of waiters) resolve()
  }

  function wakePaused() {
    const waiters = resumeWaiters.splice(0)
    for (const resolve of waiters) resolve()
  }

  async function defaultBurnClip(id, control) {
    const source = catalog.fileForAdmin(id)
    if (!source) return { ok: false }
    const seconds = probeSeconds(source) || catalog.list().find((item) => item.id === id)?.seconds || 1
    const work = workDirFor(tempDir, id)
    fs.mkdirSync(work, { recursive: true })
    const timeline = readOverlayTimeline(source)
    let index = control.segmentIndex()
    while (index * SEGMENT_SECONDS < seconds) {
      await control.waitIfPaused()
      const start = index * SEGMENT_SECONDS
      const duration = Math.min(SEGMENT_SECONDS, Math.max(0.1, seconds - start))
      let overlayFile = ''
      if (timeline) {
        overlayFile = path.join(work, `overlay-${String(index).padStart(3, '0')}.mov`)
        const built = await buildOverlayMovie({
          videoPath: source,
          timeline,
          dest: overlayFile,
          avatarDir,
          tempDir,
          start,
          duration,
        })
        if (!built) return { ok: false }
      }
      const part = path.join(work, `part-${String(index).padStart(3, '0')}.mp4`)
      const encoded = await encodeBurnSegment({
        source,
        dest: part,
        start,
        duration,
        overlayFile,
        mark: true,
        tempDir,
      })
      if (encoded.killed) {
        await control.waitIfPaused()
        continue
      }
      if (!encoded.ok) return { ok: false }
      index += 1
      control.setSegment(index)
      control.progress(Math.min(99, Math.round((Math.min(seconds, index * SEGMENT_SECONDS) / seconds) * 100)))
    }
    const parts = fs.readdirSync(work).filter((name) => /^part-\d+\.mp4$/.test(name)).sort().map((name) => path.join(work, name))
    const mp4Id = id.toLowerCase().endsWith('.mp4') ? id : id.replace(/\.[^.]+$/, '.mp4')
    const dest = path.join(recordDir, ...mp4Id.split('/'))
    const tempDest = path.join(work, 'joined.mp4')
    if (!concatBurnSegments({ parts, dest: tempDest })) return { ok: false }
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(tempDest, dest)
    if (mp4Id !== id) {
      catalog.replaceId(id, mp4Id)
      const overlayFrom = overlayPathFor(source)
      const overlayTo = overlayPathFor(dest)
      if (fs.existsSync(overlayFrom) && overlayFrom !== overlayTo && !fs.existsSync(overlayTo)) fs.renameSync(overlayFrom, overlayTo)
      try { fs.rmSync(source, { force: true }) } catch { /* 原文件删不掉时清单仍指向已烧好的 mp4 */ }
    }
    catalog.setAiMark(mp4Id)
    if (timeline) catalog.setLiveOverlay(mp4Id)
    try { fs.rmSync(work, { recursive: true, force: true }) } catch { /* 临时片段下次再清 */ }
    return { ok: true, id: mp4Id }
  }

  const runClip = typeof burnClip === 'function' ? burnClip : defaultBurnClip

  function controlFor(item) {
    return {
      waitIfPaused() {
        if (!paused) return Promise.resolve()
        return new Promise((resolve) => resumeWaiters.push(resolve))
      },
      progress(value) {
        item.progress = Math.max(0, Math.min(100, Number(value) || 0))
        persist()
      },
      progressValue() {
        return item.progress || 0
      },
      segmentIndex() {
        return Number(item.segmentIndex) || 0
      },
      setSegment(value) {
        item.segmentIndex = Number(value) || 0
        persist()
      },
    }
  }

  async function pump() {
    running = true
    try {
      while (!paused) {
        const next = items.find((item) => item.status === 'queued' || item.status === 'paused')
        if (!next) break
        current = next.id
        next.status = 'burning'
        persist()
        let result = { ok: false }
        try {
          result = await runClip(next.id, controlFor(next))
        } catch {
          result = { ok: false }
        }
        if (paused) {
          next.status = 'paused'
          persist()
          break
        }
        if (result?.id && result.id !== next.id) next.id = result.id
        next.status = result?.ok ? 'done' : 'failed'
        if (result?.ok) next.progress = 100
        current = ''
        persist()
      }
    } finally {
      running = false
      if (!paused) current = current && itemFor(current)?.status === 'burning' ? current : ''
      persist()
      notifyIdle()
    }
  }

  function startPump() {
    if (running) return runPromise
    runPromise = pump()
    return runPromise
  }

  return {
    snapshot() {
      const listed = catalog.list()
      const byId = new Map(items.map((item) => [item.id, item]))
      return {
        allowed: allowed() === true,
        paused,
        current,
        items: listed.map((clip) => {
          const saved = byId.get(clip.id)
          const burned = catalog.isBurned(clip.id)
          return {
            id: clip.id,
            status: burned ? 'done' : (saved?.status || 'idle'),
            progress: burned ? 100 : (saved?.progress || 0),
            layers: layersFor(catalog, clip.id),
          }
        }),
      }
    },
    async start() {
      if (!allowed()) throw Object.assign(new Error('烧录未开启'), { status: 403 })
      paused = false
      wakePaused()
      const known = new Set(items.map((item) => item.id))
      for (const clip of catalog.list()) {
        if (catalog.isBurned(clip.id) || known.has(clip.id)) continue
        items.push({ id: clip.id, status: 'queued', progress: 0, segmentIndex: 0 })
      }
      for (const item of items) {
        if (item.status === 'paused' || item.status === 'failed') item.status = 'queued'
      }
      persist()
      await startPump()
    },
    pause() {
      paused = true
      const active = current ? itemFor(current) : items.find((item) => item.status === 'burning')
      if (active) active.status = 'paused'
      persist()
      stopBurnEncode()
    },
    resume() {
      paused = false
      const active = current ? itemFor(current) : items.find((item) => item.status === 'paused')
      if (active && active.status === 'paused') active.status = 'queued'
      persist()
      wakePaused()
      startPump()
    },
    idle() {
      if (!running) return Promise.resolve()
      return new Promise((resolve) => idleWaiters.push(resolve))
    },
    drop(id) {
      items = items.filter((item) => item.id !== id)
      if (current === id) {
        current = ''
        stopBurnEncode()
      }
      persist()
      const work = workDirFor(tempDir, id)
      try { fs.rmSync(work, { recursive: true, force: true }) } catch { /* 临时目录下次再清 */ }
    },
  }
}
