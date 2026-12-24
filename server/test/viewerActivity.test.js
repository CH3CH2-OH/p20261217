import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createViewerActivity } from '../src/viewerActivity.js'

function store() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const file = path.join(root, 'viewerActivity.json')
  let tick = 0
  const activity = createViewerActivity({
    file,
    now: () => `2026-12-24T06:00:${String(tick++).padStart(2, '0')}.000Z`,
  })
  return { activity, file }
}

test('login records the viewer and last login time', () => {
  const { activity } = store()
  activity.recordLogin({ id: 'user-1', nickname: '小明', avatarUrl: '/a.png' })
  const listed = activity.list()
  assert.equal(listed.users.length, 1)
  assert.equal(listed.users[0].id, 'user-1')
  assert.equal(listed.users[0].nickname, '小明')
  assert.equal(listed.users[0].lastLoginAt, '2026-12-24T06:00:00.000Z')
  assert.equal(listed.users[0].spent, 0)
  assert.equal(listed.users[0].loginBalance, null)
  assert.deepEqual(listed.users[0].danmaku, { plain: 0, blue: 0, green: 0, yellow: 0, red: 0 })
})

test('login records the KK balance the viewer had at that login', () => {
  const { activity } = store()
  activity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 99994598 })
  assert.equal(activity.list().users[0].loginBalance, 99994598)
  activity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 99994497 })
  assert.equal(activity.list().users[0].loginBalance, 99994497)
})

test('charged danmaku is counted by type and listed in spend details', () => {
  const { activity } = store()
  activity.recordLogin({ id: 'user-1', nickname: '小明', avatarUrl: '' })
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '小明',
    key: 'danmaku-key-1',
    itemId: 'plain-1',
    name: '普通弹幕',
    tier: '',
    price: 1,
    text: '你好',
    status: 'quoted',
  })
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '小明',
    key: 'danmaku-key-1',
    itemId: 'plain-1',
    name: '普通弹幕',
    tier: '',
    price: 1,
    text: '你好',
    status: 'charged',
  })
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '小明',
    key: 'danmaku-key-2',
    itemId: 'green-1',
    name: '绿色 SC',
    tier: 'green',
    price: 100,
    text: '可以',
    status: 'charged',
  })
  const user = activity.list().users[0]
  assert.equal(user.spent, 101)
  assert.deepEqual(user.danmaku, { plain: 1, blue: 0, green: 1, yellow: 0, red: 0 })
  assert.equal(user.spends.length, 2)
  assert.equal(user.spends[0].name, '绿色 SC')
  assert.equal(user.spends[0].status, 'charged')
  assert.equal(user.spends[1].text, '你好')
})

test('saved viewers without a login record still appear', () => {
  const { activity } = store()
  activity.seed([{ id: 'user-2', nickname: '银子', avatarUrl: '' }])
  const user = activity.list().users[0]
  assert.equal(user.nickname, '银子')
  assert.equal(user.lastLoginAt, '')
  assert.equal(user.loginBalance, null)
})

test('viewer activity is stored by day', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const file = path.join(root, 'viewerActivity.json')
  let stamp = '2026-12-23T06:00:00.000Z'
  const activity = createViewerActivity({ file, now: () => stamp })
  activity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 100 })
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '1234',
    key: 'danmaku-key-1',
    itemId: 'plain-1',
    name: '普通弹幕',
    tier: '',
    price: 1,
    text: '昨天',
    status: 'charged',
  })
  stamp = '2026-12-24T06:00:00.000Z'
  activity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 90 })
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '1234',
    key: 'danmaku-key-2',
    itemId: 'green-1',
    name: '绿色 SC',
    tier: 'green',
    price: 100,
    text: '今天',
    status: 'charged',
  })
  const user = activity.get('user-1')
  assert.equal(user.days.length, 2)
  assert.equal(user.days[0].day, '2026-12-24')
  assert.equal(user.days[0].loginBalance, 90)
  assert.equal(user.days[0].danmaku.green, 1)
  assert.equal(user.days[0].spends[0].text, '今天')
  assert.equal(user.days[1].day, '2026-12-23')
  assert.equal(user.days[1].loginBalance, 100)
  assert.equal(user.days[1].danmaku.plain, 1)
  assert.equal(user.days[1].spends[0].text, '昨天')
  assert.equal(user.spent, 101)
})

test('daily viewer records older than two weeks are deleted', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const file = path.join(root, 'viewerActivity.json')
  let stamp = '2026-12-10T06:00:00.000Z'
  const activity = createViewerActivity({ file, now: () => stamp })
  activity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 100 })
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '1234',
    key: 'old-key',
    itemId: 'plain-1',
    name: '普通弹幕',
    tier: '',
    price: 1,
    text: '过期',
    status: 'charged',
  })
  stamp = '2026-12-24T06:00:00.000Z'
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '1234',
    key: 'new-key',
    itemId: 'plain-1',
    name: '普通弹幕',
    tier: '',
    price: 1,
    text: '还在',
    status: 'charged',
  })
  const user = activity.list().users[0]
  assert.deepEqual(user.days.map((day) => day.day), ['2026-12-24'])
  assert.equal(user.spends.length, 1)
  assert.equal(user.spends[0].text, '还在')
  assert.equal(user.spent, 1)
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(saved.users['user-1'].days['2026-12-10'], undefined)
  assert.equal(Boolean(saved.users['user-1'].days['2026-12-24']), true)
})

test('get returns one viewer after later spend is recorded', () => {
  const { activity } = store()
  activity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 100 })
  activity.recordSpend({
    playerId: 'user-1',
    nickname: '1234',
    key: 'danmaku-key-1',
    itemId: 'plain-1',
    name: '普通弹幕',
    tier: '',
    price: 1,
    text: '你好',
    status: 'charged',
  })
  const user = activity.get('user-1')
  assert.equal(user.nickname, '1234')
  assert.equal(user.spent, 1)
  assert.equal(user.danmaku.plain, 1)
  assert.equal(activity.get('missing'), null)
})
