import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveOverlayLog, overlayPathFor, readOverlayTimeline } from '../src/liveOverlayLog.js'

test('overlay sidecar sits next to the recording with the same stem', () => {
  assert.equal(
    overlayPathFor(path.join('roles', 'roleA', '1700000000000.flv')),
    path.join('roles', 'roleA', '1700000000000.overlay.json'),
  )
  assert.equal(
    overlayPathFor(path.join('live', 'room', '1700000000000.mp4')),
    path.join('live', 'room', '1700000000000.overlay.json'),
  )
})

test('live notes land on the current recording with times relative to the file stamp', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(flv), { recursive: true })
  fs.writeFileSync(flv, 'flv')
  let now = 1700000001500
  const log = createLiveOverlayLog({ recordDir, now: () => now })
  log.start({ streamKey: 'room', startedAt: 1700000001400 })
  log.note({ type: 'chat', id: 'm1', nickname: '小明', text: '你好', from: 'viewer', tier: '', avatarUrl: '' })
  now = 1700000002800
  log.note({ type: 'gift', nickname: '小明', name: '玫瑰' })
  log.stop()
  const timeline = readOverlayTimeline(flv)
  assert.equal(timeline.startedAt, 1700000000000)
  assert.deepEqual(timeline.events, [
    { at: 1500, type: 'chat', id: 'm1', nickname: '小明', text: '你好', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 2800, type: 'gift', nickname: '小明', name: '玫瑰' },
  ])
})

test('notes wait until the live flv appears', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const dir = path.join(recordDir, 'live', 'room')
  fs.mkdirSync(dir, { recursive: true })
  let now = 1700000001200
  const timers = []
  const log = createLiveOverlayLog({
    recordDir,
    now: () => now,
    schedule: (fn, ms) => {
      const id = { fn, ms }
      timers.push(id)
      return id
    },
    cancel: (id) => {
      const index = timers.indexOf(id)
      if (index >= 0) timers.splice(index, 1)
    },
  })
  log.start({ streamKey: 'room', startedAt: 1700000001000 })
  log.note({ type: 'speech.start', hostName: '主播', say: '欢迎', replyTo: null })
  assert.equal(fs.existsSync(path.join(dir, '1700000000000.overlay.json')), false)
  const flv = path.join(dir, '1700000000000.flv')
  fs.writeFileSync(flv, 'flv')
  now = 1700000001400
  timers.shift().fn()
  log.stop()
  const timeline = readOverlayTimeline(flv)
  assert.equal(timeline.events[0].type, 'speech.start')
  assert.equal(timeline.events[0].at, 1200)
  assert.equal(timeline.events[0].say, '欢迎')
})

test('a missing or broken sidecar is not treated as a timeline', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-'))
  const flv = path.join(root, '1700000000000.flv')
  fs.writeFileSync(flv, 'flv')
  assert.equal(readOverlayTimeline(flv), null)
  fs.writeFileSync(overlayPathFor(flv), '{')
  assert.equal(readOverlayTimeline(flv), null)
})
