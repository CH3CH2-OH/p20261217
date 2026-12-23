import test from 'node:test'
import assert from 'node:assert/strict'
import { overlayStateAt } from '../src/overlayState.js'

const timeline = {
  startedAt: 1700000000000,
  events: [
    { at: 100, type: 'chat', id: 'a', nickname: '甲', text: '1', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 200, type: 'chat', id: 'b', nickname: '乙', text: '2', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 300, type: 'chat', id: 'c', nickname: '丙', text: '3', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 400, type: 'chat', id: 'd', nickname: '丁', text: '4', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 500, type: 'chat', id: 'e', nickname: '戊', text: '5', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 600, type: 'chat', id: 'f', nickname: '己', text: '6', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 700, type: 'chat', id: 'g', nickname: '庚', text: '7', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 800, type: 'gift', nickname: '小红', name: '玫瑰' },
    { at: 900, type: 'chat', id: 'p', nickname: '小明', text: '加油', from: 'viewer', tier: 'blue', avatarUrl: '' },
    { at: 900, type: 'danmaku.start', id: 'p', nickname: '小明', avatarUrl: '', text: '加油', tier: 'blue', price: 10, seconds: 2, sentAt: 1700000000900 },
    { at: 1000, type: 'speech.start', hostName: '主播', say: '收到', replyTo: { nickname: '小明', text: '加油' } },
    { at: 1600, type: 'speech.end' },
    { at: 1700, type: 'chat.remove', id: 'g' },
    { at: 1800, type: 'danmaku.end', id: 'p' },
  ],
}

test('overlay state keeps six public lines, caption, fly and danmaku countdown', () => {
  const early = overlayStateAt(timeline, 750)
  assert.deepEqual(early.screen.map((line) => line.id), ['b', 'c', 'd', 'e', 'f', 'g'])
  const gifted = overlayStateAt(timeline, 850)
  assert.equal(gifted.screen.at(-1).kind, 'gift')
  assert.equal(gifted.screen.at(-1).text, '送出了玫瑰')
  const flying = overlayStateAt(timeline, 1000)
  assert.equal(flying.caption.say, '收到')
  assert.equal(flying.caption.replyTo.text, '加油')
  assert.equal(flying.fly.id, 'p')
  assert.equal(flying.fly.progress > 0 && flying.fly.progress < 1, true)
  assert.equal(flying.danmaku[0].id, 'p')
  const later = overlayStateAt(timeline, 1400)
  assert.equal(later.fly, null)
  assert.equal(later.caption.say, '收到')
  const hidden = overlayStateAt(timeline, 1650)
  assert.equal(hidden.caption, null)
  const removed = overlayStateAt(timeline, 1750)
  assert.equal(removed.screen.some((line) => line.id === 'g'), false)
  const ended = overlayStateAt(timeline, 1850)
  assert.equal(ended.danmaku.length, 0)
})

test('paid danmaku expires from the chip bar when its seconds run out', () => {
  const state = overlayStateAt(timeline, 3000)
  assert.equal(state.danmaku.length, 0)
})
