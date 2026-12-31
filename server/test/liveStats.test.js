import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveStats, visitorKey } from '../src/liveStats.js'

function store(now = () => '2026-12-31T04:00:00.000Z') {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'live-stats-')), 'liveStats.json')
  return {
    file,
    stats: createLiveStats({ file, now, timeZone: () => 'Asia/Shanghai' }),
  }
}

test('visitor keys prefer player id and fall back to ip', () => {
  assert.equal(visitorKey({ playerId: 'user-1', ip: '203.0.113.8' }), 'user:user-1')
  assert.equal(visitorKey({ playerId: '', ip: '::ffff:203.0.113.8' }), 'ip:203.0.113.8')
  assert.equal(visitorKey({ playerId: '', ip: '' }), '')
})

test('missing stats file is empty and same visitor counts once per day', () => {
  const { stats } = store()
  stats.recordVisit({ playerId: 'user-1', ip: '203.0.113.8' })
  stats.recordVisit({ playerId: 'user-1', ip: '198.51.100.2' })
  stats.recordVisit({ playerId: '', ip: '203.0.113.9' })
  const body = stats.query({ from: '2026-12-31', to: '2026-12-31' })
  assert.equal(body.uv, 2)
  assert.equal(body.days, 1)
  assert.equal(body.current, null)
  assert.deepEqual(body.rounds, [])
})

test('range uv unions visitors across days', () => {
  let stamp = '2026-12-30T16:00:00.000Z'
  const { stats } = store(() => stamp)
  stats.recordVisit({ playerId: 'user-1', ip: '' })
  stamp = '2026-12-31T16:00:00.000Z'
  stats.recordVisit({ playerId: 'user-1', ip: '' })
  stats.recordVisit({ playerId: 'user-2', ip: '' })
  assert.equal(stats.query({ from: '2026-12-31', to: '2026-12-31' }).uv, 1)
  assert.equal(stats.query({ from: '2027-01-01', to: '2027-01-01' }).uv, 2)
  const range = stats.query({ from: '2026-12-31', to: '2027-01-01' })
  assert.equal(range.days, 2)
  assert.equal(range.uv, 2)
})

test('a finished round keeps unique viewers, danmaku, income and duration', () => {
  let stamp = '2026-12-31T04:00:00.000Z'
  const { stats } = store(() => stamp)
  stats.beginRound({ sessionId: 'sess-1', hostName: '主播小晚', roleId: 'role-a' })
  stats.recordVisit({ playerId: 'user-1', ip: '203.0.113.8' })
  stats.recordVisit({ playerId: 'user-1', ip: '203.0.113.8' })
  stats.recordVisit({ playerId: '', ip: '203.0.113.9' })
  stats.recordDanmaku('')
  stats.recordDanmaku('green')
  stats.recordDanmaku('green')
  stats.recordIncome(100)
  stats.recordIncome(20)
  stamp = '2026-12-31T04:02:00.000Z'
  const finished = stats.finishRound()
  assert.equal(finished.uniqueViewers, 2)
  assert.equal(finished.danmakuTotal, 3)
  assert.deepEqual(finished.danmaku, { plain: 1, blue: 0, green: 2, yellow: 0, red: 0 })
  assert.equal(finished.income, 120)
  assert.equal(finished.seconds, 120)
  assert.equal(finished.hostName, '主播小晚')
  const body = stats.query({ from: '2026-12-31', to: '2026-12-31' })
  assert.equal(body.current, null)
  assert.equal(body.rounds.length, 1)
  assert.equal(body.rounds[0].sessionId, 'sess-1')
  assert.equal(JSON.stringify(body).includes('user:user-1'), false)
})

test('rounds are kept after more than 20 lives and survive reload', () => {
  const { file, stats } = store()
  for (let index = 0; index < 21; index += 1) {
    stats.beginRound({ sessionId: `sess-${index}`, hostName: '主播', roleId: 'role-a' })
    stats.finishRound()
  }
  const again = createLiveStats({ file, now: () => '2026-12-31T05:00:00.000Z', timeZone: () => 'Asia/Shanghai' })
  assert.equal(again.query({ from: '2026-12-31', to: '2026-12-31' }).rounds.length, 21)
})

test('unfinished current round is recovered on startup', () => {
  const { file, stats } = store(() => '2026-12-31T04:00:00.000Z')
  stats.beginRound({ sessionId: 'sess-open', hostName: '主播', roleId: 'role-a' })
  stats.recordVisit({ playerId: 'user-1', ip: '' })
  const again = createLiveStats({ file, now: () => '2026-12-31T04:10:00.000Z', timeZone: () => 'Asia/Shanghai' })
  again.recoverUnfinished()
  const body = again.query({ from: '2026-12-31', to: '2026-12-31' })
  assert.equal(body.current, null)
  assert.equal(body.rounds[0].sessionId, 'sess-open')
  assert.equal(body.rounds[0].uniqueViewers, 1)
  assert.equal(body.rounds[0].endedAt, '2026-12-31T04:10:00.000Z')
})

test('invalid date range throws 400', () => {
  const { stats } = store()
  assert.throws(() => stats.query({ from: '2026-13-01', to: '2026-12-31' }), (error) => error.status === 400)
  assert.throws(() => stats.query({ from: '2026-12-31', to: '2026-12-30' }), (error) => error.status === 400)
})

test('corrupt stats file is treated as empty', () => {
  const { file } = store()
  fs.writeFileSync(file, '{bad')
  const stats = createLiveStats({ file, now: () => '2026-12-31T04:00:00.000Z', timeZone: () => 'Asia/Shanghai' })
  assert.equal(stats.query({}).uv, 0)
})
