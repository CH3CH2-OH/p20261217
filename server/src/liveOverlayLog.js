import fs from 'node:fs'
import path from 'node:path'

export function overlayPathFor(videoPath) {
  return String(videoPath || '').replace(/\.[^.]+$/, '.overlay.json')
}

export function readOverlayTimeline(videoPath) {
  try {
    const value = JSON.parse(fs.readFileSync(overlayPathFor(videoPath), 'utf8'))
    if (!value || typeof value !== 'object' || !Array.isArray(value.events)) return null
    const startedAt = Number(value.startedAt)
    return {
      startedAt: Number.isFinite(startedAt) ? startedAt : 0,
      events: value.events.filter((item) => item && typeof item === 'object' && typeof item.type === 'string'),
    }
  } catch {
    return null
  }
}

function writeTimeline(file, startedAt, events) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ startedAt, events }, null, 2) + '\n')
}

function newestLiveFlv(recordDir, streamKey, startedAt) {
  const dir = path.join(recordDir, 'live', String(streamKey || ''))
  if (!streamKey || !fs.existsSync(dir)) return ''
  const floor = Number(startedAt) > 0 ? Number(startedAt) - 5000 : 0
  let best = ''
  let bestStamp = -1
  for (const name of fs.readdirSync(dir)) {
    if (!name.toLowerCase().endsWith('.flv')) continue
    const stamp = Number(path.basename(name, path.extname(name)))
    if (!Number.isFinite(stamp) || stamp < floor) continue
    if (stamp >= bestStamp) {
      bestStamp = stamp
      best = path.join(dir, name)
    }
  }
  return best
}

export function createLiveOverlayLog({
  recordDir,
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
} = {}) {
  let active = false
  let streamKey = ''
  let startedAt = 0
  let origin = 0
  let file = ''
  let events = []
  let pending = []
  let timer = null

  function clearTimer() {
    if (timer == null) return
    cancel(timer)
    timer = null
  }

  function attach(flv) {
    file = flv
    const stamp = Number(path.basename(flv, path.extname(flv)))
    origin = Number.isFinite(stamp) && stamp > 0 ? stamp : startedAt
    const saved = readOverlayTimeline(flv)
    events = saved?.events ? [...saved.events] : []
    for (const item of pending) events.push({ ...item.event, at: Math.max(0, item.notedAt - origin) })
    pending = []
    writeTimeline(overlayPathFor(file), origin, events)
  }

  function watch() {
    clearTimer()
    if (!active || file) return
    const flv = newestLiveFlv(recordDir, streamKey, startedAt)
    if (flv) {
      attach(flv)
      return
    }
    timer = schedule(() => {
      timer = null
      watch()
    }, 200)
    if (timer && typeof timer.unref === 'function') timer.unref()
  }

  function stampEvent(event) {
    const at = Math.max(0, now() - origin)
    return { ...event, at }
  }

  return {
    start(input) {
      this.stop()
      active = true
      streamKey = String(input?.streamKey || '')
      startedAt = Number(input?.startedAt) || now()
      origin = startedAt
      file = ''
      events = []
      pending = []
      watch()
    },
    note(event) {
      if (!active || !event || typeof event.type !== 'string') return
      if (!file) watch()
      if (!file) {
        pending.push({ event: { ...event }, notedAt: now() })
        return
      }
      events.push(stampEvent(event))
      writeTimeline(overlayPathFor(file), origin, events)
    },
    stop() {
      if (active && !file) {
        const flv = newestLiveFlv(recordDir, streamKey, startedAt)
        if (flv) attach(flv)
      }
      clearTimer()
      active = false
      streamKey = ''
      startedAt = 0
      origin = 0
      file = ''
      events = []
      pending = []
    },
    currentFile() {
      return file
    },
  }
}
