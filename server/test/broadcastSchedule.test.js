import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createApp, listen } from '../src/http.js'
import { createBroadcastScheduler, formatNextStart, inBroadcastWindow, nextBroadcastStart, scheduleAction } from '../src/broadcastSchedule.js'

const morning = new Date(2026, 11, 18, 10, 15)
const evening = new Date(2026, 11, 18, 22, 30)
const afterMidnight = new Date(2026, 11, 19, 0, 30)

test('a daily window includes the start minute and excludes the end minute', () => {
  assert.equal(inBroadcastWindow('09:00', '22:00', morning), true)
  assert.equal(inBroadcastWindow('09:00', '22:00', new Date(2026, 11, 18, 22, 0)), false)
  assert.equal(inBroadcastWindow('22:00', '02:00', evening), true)
  assert.equal(inBroadcastWindow('22:00', '02:00', afterMidnight), true)
  assert.equal(inBroadcastWindow('22:00', '02:00', morning), false)
  assert.equal(inBroadcastWindow('10:00', '10:00', morning), false)
})

test('only an idle room inside the window starts, and a live room outside it stops', () => {
  const schedule = { enabled: true, startTime: '09:00', endTime: '22:00' }
  assert.equal(scheduleAction({ ...schedule, status: 'idle', now: morning }), 'start')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: morning }), 'none')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: evening }), 'stop')
  assert.equal(scheduleAction({ ...schedule, status: 'starting', now: evening }), 'stop')
  assert.equal(scheduleAction({ ...schedule, enabled: false, status: 'idle', now: morning }), 'none')
  assert.equal(scheduleAction({ ...schedule, enabled: false, status: 'live', now: evening }), 'none')
})

test('a failed automatic start waits before trying again', async () => {
  let starts = 0
  let current = 0
  const scheduler = createBroadcastScheduler({
    loadSchedule: () => ({ enabled: true, startTime: '09:00', endTime: '22:00' }),
    getStatus: () => 'idle',
    start: async () => {
      starts += 1
      throw new Error('your balance is empty')
    },
    stop: async () => {},
    now: () => morning,
    clock: () => current,
    retryMs: 60000,
  })
  await scheduler.tick()
  await scheduler.tick()
  current = 60000
  await scheduler.tick()
  assert.equal(starts, 2)
  assert.equal(scheduler.lastError(), 'your balance is empty')
})

test('the next start is later today before the window and tomorrow after it opens', () => {
  const schedule = { enabled: true, startTime: '09:00', endTime: '22:00' }
  const before = nextBroadcastStart(schedule, new Date(2026, 11, 18, 8, 0))
  const during = nextBroadcastStart(schedule, new Date(2026, 11, 18, 10, 0))
  assert.equal(formatNextStart(before), '2026/12/18 09:00')
  assert.equal(formatNextStart(during), '2026/12/19 09:00')
  assert.equal(nextBroadcastStart({ enabled: false, startTime: '09:00', endTime: '22:00' }, morning), null)
})

test('a dated slot starts only on that date and the watch time uses yyyy/mm/dd hh:mm', () => {
  const slots = [
    { date: '2026-12-20', startTime: '14:00', endTime: '16:00' },
    { date: '2026-12-18', startTime: '18:00', endTime: '20:00' },
  ]
  const before = new Date(2026, 11, 18, 8, 0)
  const during = new Date(2026, 11, 18, 19, 0)
  const otherDay = new Date(2026, 11, 19, 19, 0)
  assert.equal(formatNextStart(nextBroadcastStart({ enabled: false, slots }, before)), '2026/12/18 18:00')
  assert.equal(scheduleAction({ enabled: true, slots, status: 'idle', now: during }), 'start')
  assert.equal(scheduleAction({ enabled: true, slots, status: 'live', now: otherDay }), 'stop')
  assert.equal(scheduleAction({ enabled: true, slots, status: 'idle', now: otherDay }), 'none')
})

test('off-air lobby lists records and omits an empty replay', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveSchedule({ enabled: true, startTime: '23:40', endTime: '23:50', replayUrl: 'https://example.com/replay.mp4' })
  store.beginBroadcast(new Date('2026-12-18T02:45:00Z'))
  const record = store.finishBroadcast(new Date('2026-12-18T02:47:00Z'))
  assert.equal(record.seconds, 120)
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, playbackUrl: null }) },
    voices: async () => [],
  }))
  const body = await (await fetch(base + '/api/live')).json()
  assert.equal(body.replayUrl, 'https://example.com/replay.mp4')
  assert.equal(body.records[0].seconds, 120)
  assert.equal(body.status, 'idle')
  const cleared = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, startTime: '23:40', endTime: '23:50', replayUrl: '' }),
  })
  assert.equal(cleared.status, 200)
  assert.equal((await (await fetch(base + '/api/live')).json()).replayUrl, null)
  const rejected = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, startTime: '23:40', endTime: '23:50', replayUrl: 'http://example.com/a.mp4' }),
  })
  assert.equal(rejected.status, 400)
  assert.equal((await rejected.json()).error, '回放地址必须是 https')
})

test('schedule settings require the admin token and reject an empty window', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle' }) },
    voices: async () => [],
  }))
  const denied = await fetch(base + '/api/admin/schedule')
  assert.equal(denied.status, 401)
  const later = new Date(Date.now() + 2 * 60 * 60 * 1000)
  const after = new Date(later.getTime() + 10 * 60 * 1000)
  const clock = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const saved = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, startTime: clock(later), endTime: clock(after) }),
  })
  assert.equal(saved.status, 200)
  const body = await saved.json()
  assert.equal(body.enabled, true)
  assert.equal(body.active, false)
  assert.equal(body.lastError, null)
  const rejected = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, startTime: '10:00', endTime: '10:00' }),
  })
  assert.equal(rejected.status, 400)
  assert.equal((await rejected.json()).error, '开播时间和关播时间不能相同')
})
