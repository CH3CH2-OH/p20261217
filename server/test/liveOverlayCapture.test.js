import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveOverlayLog, readOverlayTimeline } from '../src/liveOverlayLog.js'
import { createLiveOverlayCapture } from '../src/liveOverlayCapture.js'

test('official live chat, speech, gift, paid danmaku and removal are written to the timeline', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-cap-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(flv), { recursive: true })
  fs.writeFileSync(flv, 'flv')
  let now = 1700000001000
  const log = createLiveOverlayLog({ recordDir, now: () => now })
  const capture = createLiveOverlayCapture({ log })
  capture.start({ streamKey: 'room', startedAt: 1700000000000 })
  capture.onRoomEvent({
    type: 'chat', id: 'm1', from: 'viewer', nickname: '小明', avatarUrl: '/media/avatars/face.jpg',
    text: '你好', tier: '', 
  })
  now = 1700000001300
  capture.onRoomEvent({
    type: 'chat', id: 'm2', from: 'viewer', nickname: '小明', avatarUrl: '/media/avatars/face.jpg',
    text: '加油', tier: 'blue', price: 10, seconds: 60, sentAt: 1700000001300,
  })
  now = 1700000001800
  capture.onRoomEvent({
    type: 'speech', say: '收到', hostName: '主播', replyTo: { nickname: '小明', text: '你好' },
  })
  now = 1700000002000
  capture.onRoomEvent({ type: 'chat', id: 'h1', from: 'character', nickname: '主播', avatarUrl: '', text: '收到' })
  now = 1700000002400
  capture.onGift({ type: 'gift', nickname: '小红', name: '玫瑰', emoji: '🌹' })
  now = 1700000003000
  capture.onRoomEvent({ type: 'speech', say: '', hostName: '主播', replyTo: null })
  now = 1700000003200
  capture.onPublish({ type: 'chat.removed', id: 'm2' })
  capture.onPublish({ type: 'danmaku.removed', id: 'm2' })
  capture.stop()
  const types = readOverlayTimeline(flv).events.map((item) => item.type)
  assert.deepEqual(types, [
    'chat',
    'chat',
    'danmaku.start',
    'speech.start',
    'chat',
    'gift',
    'speech.end',
    'chat.remove',
    'danmaku.end',
  ])
  const paid = readOverlayTimeline(flv).events.find((item) => item.type === 'danmaku.start')
  assert.equal(paid.id, 'm2')
  assert.equal(paid.tier, 'blue')
  assert.equal(paid.seconds, 60)
  assert.equal(paid.avatarUrl, '/media/avatars/face.jpg')
  const gift = readOverlayTimeline(flv).events.find((item) => item.type === 'gift')
  assert.equal(gift.nickname, '小红')
  assert.equal(gift.name, '玫瑰')
  const speech = readOverlayTimeline(flv).events.find((item) => item.type === 'speech.start')
  assert.equal(speech.replyTo.nickname, '小明')
  assert.equal(speech.replyTo.text, '你好')
})

test('the live server starts overlay capture for official recorded broadcasts', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('createLiveOverlayCapture'), true)
  assert.equal(source.includes('overlayCapture.onRoomEvent'), true)
  assert.equal(source.includes('overlayCapture.onGift'), true)
  assert.equal(source.includes('onPublish:'), true)
  assert.equal(source.includes('if (recordBurnEnabled())'), true)
  assert.equal(source.includes('await convertFinishedFlvs'), true)
  assert.equal(source.includes('await markFinishedRecordings'), true)
  assert.equal(source.includes("store.liveSource() !== 'tools'"), true)
})
