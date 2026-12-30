import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createApp, listen } from '../src/http.js'
import { createBroadcastScheduler, currentPlan, formatNextStart, inBroadcastWindow, nextBroadcastStart, normalizePlans, overrideConflicts, scheduleAction } from '../src/broadcastSchedule.js'
import { adminLogin, adminUsersFor } from './adminAuth.js'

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
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const body = await (await fetch(base + '/api/live')).json()
  assert.equal(body.replayUrl, 'https://example.com/replay.mp4')
  assert.equal(body.records[0].seconds, 120)
  assert.equal(body.status, 'idle')
  const cleared = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: true, startTime: '23:40', endTime: '23:50', replayUrl: '' }),
  })
  assert.equal(cleared.status, 200)
  assert.equal((await (await fetch(base + '/api/live')).json()).replayUrl, null)
  const rejected = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: true, startTime: '23:40', endTime: '23:50', replayUrl: 'http://example.com/a.mp4' }),
  })
  assert.equal(rejected.status, 400)
  assert.equal((await rejected.json()).error, '回放地址必须是 https')
})

test('watch pages receive the configured return address', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00', replayUrl: '', exitUrl: 'https://example.com/home' })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, playbackUrl: null }) },
    voices: async () => [],
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  assert.equal((await (await fetch(base + '/api/live')).json()).exitUrl, 'https://example.com/home')
  const cleared = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: false, startTime: '09:00', endTime: '22:00', replayUrl: '', exitUrl: '' }),
  })
  assert.equal(cleared.status, 200)
  assert.equal((await (await fetch(base + '/api/live')).json()).exitUrl, null)
  const rejected = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: false, startTime: '09:00', endTime: '22:00', replayUrl: '', exitUrl: 'javascript:alert(1)' }),
  })
  assert.equal(rejected.status, 400)
  assert.equal((await rejected.json()).error, '返回地址必须是 http 或 https')
})

test('schedule settings reject an empty window', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle' }) },
    voices: async () => [],
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const opened = await fetch(base + '/api/admin/schedule', { headers })
  assert.equal(opened.status, 200)
  const later = new Date(Date.now() + 2 * 60 * 60 * 1000)
  const after = new Date(later.getTime() + 10 * 60 * 1000)
  const clock = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const saved = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: true, startTime: clock(later), endTime: clock(after) }),
  })
  assert.equal(saved.status, 200)
  const body = await saved.json()
  assert.equal(body.enabled, true)
  assert.equal(body.active, false)
  assert.equal(body.lastError, null)
  const rejected = await fetch(base + '/api/admin/schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: true, startTime: '10:00', endTime: '10:00' }),
  })
  assert.equal(rejected.status, 400)
  assert.equal((await rejected.json()).error, '开播时间和关播时间不能相同')
})

test('weekly and overnight plans follow the room timezone and pause after a manual stop', () => {
  const plans = normalizePlans([
    { id: 'tavern', kind: 'weekly', roleId: 'host', weekdays: [3, 5], startTime: '19:00', endTime: '21:00', enabled: true },
    { id: 'late', kind: 'once', roleId: 'lin', date: '2026-12-24', startTime: '22:00', endTime: '02:00', endsNextDay: true, enabled: true },
  ])
  const schedule = { plans, timezone: 'Asia/Shanghai' }
  const wednesday = new Date('2026-12-16T11:30:00Z')
  const tuesday = new Date('2026-12-15T11:30:00Z')
  const afterMidnight = new Date('2026-12-24T17:30:00Z')
  assert.equal(currentPlan(schedule, wednesday)?.id, 'tavern')
  assert.equal(currentPlan(schedule, tuesday), null)
  assert.equal(currentPlan(schedule, afterMidnight)?.id, 'late')
  assert.equal(scheduleAction({ ...schedule, status: 'idle', now: wednesday }), 'start')
  assert.equal(scheduleAction({ ...schedule, status: 'idle', now: wednesday, pausedUntil: '2026-12-16T13:00:00.000Z' }), 'none')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: tuesday }), 'stop')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: tuesday, manualHold: true }), 'none')
  assert.equal(formatNextStart(nextBroadcastStart(schedule, tuesday), 'Asia/Shanghai'), '2026/12/16 19:00')
})

test('overlapping plans name the other role and a basic save keeps the room plans', async () => {
  assert.throws(
    () => normalizePlans([
      { id: 'linplan', kind: 'weekly', roleId: 'lin', weekdays: [3], startTime: '20:00', endTime: '22:00', enabled: true },
      { id: 'hostplan', kind: 'weekly', roleId: 'host', weekdays: [3], startTime: '21:00', endTime: '23:00', enabled: true },
    ], { names: { lin: '月下酒馆 · 琳' } }),
    /与「月下酒馆 · 琳」周三 20:00-22:00 重叠/,
  )
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const created = store.createRole()
  const roleId = created.roles[created.roles.length - 1].id
  store.saveRole(roleId, { hostName: '酒馆主人', image: 'https://example.com/host.png', gender: '女', published: true })
  store.saveSchedule({
    enabled: false,
    startTime: '09:00',
    endTime: '22:00',
    timezone: 'Asia/Shanghai',
    plans: [{ id: 'tavern', kind: 'weekly', roleId, weekdays: [1, 3, 5], startTime: '19:00', endTime: '21:00', enabled: true }],
  })
  store.saveSchedule({ enabled: true, startTime: '09:00', endTime: '22:00', replayUrl: '' })
  const kept = store.loadSchedule()
  assert.equal(kept.plans[0].id, 'tavern')
  assert.equal(kept.timezone, 'Asia/Shanghai')
  assert.equal(kept.enabled, true)
})

test('a leftover plan for a deleted role does not block saving another published role', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const first = store.createRole().roles.at(-1).id
  store.saveRole(first, { hostName: '豆包', image: 'https://example.com/doubao.png', gender: '女', published: true })
  const second = store.createRole().roles.at(-1).id
  store.saveRole(second, { hostName: '豆包2', image: 'https://example.com/doubao2.png', gender: '女', published: true })
  store.saveSchedule({
    enabled: false,
    startTime: '09:00',
    endTime: '22:00',
    timezone: 'Asia/Shanghai',
    plans: [
      { id: 'keepdoubao', kind: 'once', roleId: first, date: '2026-12-21', weekdays: [], startTime: '21:00', endTime: '22:00', enabled: true },
      { id: 'olddoubao2', kind: 'weekly', roleId: second, date: '', weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '19:00', endTime: '21:00', enabled: true },
    ],
  })
  store.deleteRole(second)
  assert.deepEqual(store.loadSchedule().plans.map((plan) => plan.id), ['keepdoubao'])
  const saved = store.saveSchedule({
    enabled: false,
    startTime: '09:00',
    endTime: '22:00',
    timezone: 'Asia/Shanghai',
    plans: [
      { id: 'keepdoubao', kind: 'once', roleId: first, date: '2026-12-21', weekdays: [], startTime: '21:00', endTime: '22:00', enabled: true },
      { id: 'olddoubao2', kind: 'weekly', roleId: second, date: '', weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '19:00', endTime: '21:00', enabled: true },
    ],
    manualHold: true,
  })
  assert.deepEqual(saved.plans.map((plan) => plan.id), ['keepdoubao'])
  assert.equal(store.activateRole(first), true)
})

test('an overlapping leftover plan for a deleted role does not hide published plans', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({ dataDir, projectRoot: root })
  const first = store.createRole().roles.at(-1).id
  store.saveRole(first, { hostName: '豆包', image: 'https://example.com/doubao.png', gender: '女', published: true })
  store.saveSchedule({
    enabled: false,
    startTime: '09:00',
    endTime: '22:00',
    timezone: 'Asia/Shanghai',
    plans: [
      { id: 'keepdoubao', kind: 'once', roleId: first, date: '2026-12-21', weekdays: [], startTime: '19:00', endTime: '21:00', enabled: true },
    ],
  })
  const file = path.join(dataDir, 'schedule.json')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  raw.plans.push({ id: 'olddoubao2', kind: 'weekly', roleId: 'd1ad72abe87b', date: '', weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: '19:00', endTime: '21:00', enabled: true })
  fs.writeFileSync(file, JSON.stringify(raw))
  assert.deepEqual(store.loadSchedule().plans.map((plan) => plan.id), ['keepdoubao'])
})

test('a temporary slot lists overlapped plans and skips only that date', () => {
  const plans = normalizePlans([
    { id: 'hosta', kind: 'weekly', roleId: 'rolea', weekdays: [1], startTime: '08:00', endTime: '10:00', enabled: true },
    { id: 'hostb', kind: 'weekly', roleId: 'roleb', weekdays: [1], startTime: '10:00', endTime: '12:00', enabled: true },
  ])
  const names = { rolea: '主播A', roleb: '主播B' }
  const conflicts = overrideConflicts(plans, '2026-12-21T09:00', '2026-12-21T10:00', 'Asia/Shanghai', names)
  assert.deepEqual(conflicts.map((item) => item.planId), ['hosta'])
  const later = overrideConflicts(plans, '2026-12-21T09:00', '2026-12-21T11:00', 'Asia/Shanghai', names)
  assert.deepEqual(later.map((item) => item.planId), ['hosta', 'hostb'])
  const schedule = {
    plans,
    timezone: 'Asia/Shanghai',
    skipMarks: [{ planId: 'hosta', date: '2026-12-21' }],
  }
  assert.equal(currentPlan(schedule, new Date('2026-12-21T01:30:00Z')), null)
  assert.equal(currentPlan(schedule, new Date('2026-12-28T01:30:00Z'))?.id, 'hosta')
})

test('plans record replay only when the flag is true', () => {
  const [closed, opened] = normalizePlans([
    { id: 'plana', kind: 'once', roleId: 'roleA', date: '2026-12-22', startTime: '19:00', endTime: '21:00', enabled: true },
    { id: 'planb', kind: 'weekly', roleId: 'roleA', weekdays: [1], startTime: '19:00', endTime: '21:00', enabled: true, recordReplay: true },
  ])
  assert.equal(closed.recordReplay, false)
  assert.equal(opened.recordReplay, true)
})

test('admin live query exposes history records and current open session', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.beginBroadcast(new Date('2026-12-18T02:45:00Z'), { sessionId: 'sess-hist', hostName: '主播小晚', roleId: 'role-a' })
  store.finishBroadcast(new Date('2026-12-18T02:47:00Z'), { viewers: 3, chats: 1 })
  store.beginBroadcast(new Date('2026-12-18T03:00:00Z'), { sessionId: 'sess-open', hostName: '主播小晚', roleId: 'role-a' })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: {
      getState: () => ({ status: 'live', sessionId: 'sess-open', playbackUrl: null }),
      adminState: async () => ({ status: 'live', sessionId: 'sess-open' }),
    },
    voices: async () => [],
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const body = await (await fetch(base + '/api/admin/live', { headers })).json()
  assert.equal(body.records[0].sessionId, 'sess-hist')
  assert.equal(body.records[0].seconds, 120)
  assert.equal(body.current.sessionId, 'sess-open')
  assert.equal(body.current.startedAt, '2026-12-18T03:00:00.000Z')
})

test('broadcast records persist session id, host, role and start/end times', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.beginBroadcast(new Date('2026-12-18T02:45:00Z'), {
    sessionId: 'sess-123',
    hostName: '主播小晚',
    roleId: 'role-a',
  })
  const open = store.openBroadcastState()
  assert.equal(open.sessionId, 'sess-123')
  assert.equal(open.hostName, '主播小晚')
  assert.equal(open.roleId, 'role-a')
  assert.equal(open.startedAt, '2026-12-18T02:45:00.000Z')
  const record = store.finishBroadcast(new Date('2026-12-18T02:47:00Z'), { viewers: 4, chats: 2 })
  assert.equal(record.seconds, 120)
  assert.equal(record.sessionId, 'sess-123')
  assert.equal(record.hostName, '主播小晚')
  assert.equal(record.roleId, 'role-a')
  assert.equal(record.startedAt, '2026-12-18T02:45:00.000Z')
  assert.equal(record.endedAt, '2026-12-18T02:47:00.000Z')
  assert.equal(store.openBroadcastState(), null)
  assert.equal(store.broadcastRecords()[0].sessionId, 'sess-123')
})

test('scheduler starts a due override and does not restart a skipped plan', () => {
  const override = { source: 'role', roleId: 'rolec', startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00' }
  const schedule = {
    plans: normalizePlans([{ id: 'hosta', kind: 'weekly', roleId: 'rolea', weekdays: [1], startTime: '08:00', endTime: '10:00', enabled: true }]),
    timezone: 'Asia/Shanghai',
    tempLive: override,
    skipMarks: [{ planId: 'hosta', date: '2026-12-21' }],
  }
  const during = new Date('2026-12-21T01:30:00Z')
  assert.equal(scheduleAction({ ...schedule, status: 'idle', now: during }), 'start')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: during }), 'none')
  const after = new Date('2026-12-21T02:00:00Z')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: after }), 'stop')
  assert.equal(scheduleAction({ ...schedule, status: 'idle', now: after }), 'none')
})
