import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createViewerActivity } from '../src/viewerActivity.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

test('admin can list logged-in viewers with spend details', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const viewerActivity = createViewerActivity({
    file: path.join(root, 'data', 'viewerActivity.json'),
    now: () => '2026-12-24T06:42:00.000Z',
  })
  viewerActivity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 99994598 })
  viewerActivity.recordSpend({
    playerId: 'user-1',
    nickname: '1234',
    key: 'danmaku-key-1',
    itemId: 'item_3',
    name: '绿色 SC',
    tier: 'green',
    price: 100,
    text: '可以',
    status: 'charged',
  })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    viewerActivity,
  })
  const base = await listen(server)
  const denied = await fetch(base + '/api/admin/viewers')
  assert.equal(denied.status, 401)
  const { headers } = await adminLogin(base)
  const listed = await fetch(base + '/api/admin/viewers', { headers })
  assert.equal(listed.status, 200)
  const body = await listed.json()
  assert.equal(body.users[0].nickname, '1234')
  assert.equal(body.users[0].lastLoginAt, '2026-12-24T06:42:00.000Z')
  assert.equal(body.users[0].loginBalance, 99994598)
  assert.equal(body.users[0].danmaku.green, 1)
  assert.equal(body.users[0].spends[0].price, 100)
  assert.equal(body.users[0].days[0].day, '2026-12-24')
  server.close()
})

test('admin can refresh one viewer and read the current KK balance', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const viewerActivity = createViewerActivity({
    file: path.join(root, 'data', 'viewerActivity.json'),
    now: () => '2026-12-24T06:42:00.000Z',
  })
  viewerActivity.recordLogin({ id: 'user-1', nickname: '1234', avatarUrl: '', loginBalance: 99994598 })
  const asked = []
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    viewerActivity,
    shop: {
      async balanceFor(id) {
        asked.push(id)
        return 99994400
      },
    },
  })
  const base = await listen(server)
  const denied = await fetch(base + '/api/admin/viewers/user-1')
  assert.equal(denied.status, 401)
  const { headers } = await adminLogin(base)
  viewerActivity.recordSpend({
    playerId: 'user-1',
    nickname: '1234',
    key: 'danmaku-key-2',
    itemId: 'item_3',
    name: '绿色 SC',
    tier: 'green',
    price: 100,
    text: '刷新后',
    status: 'charged',
  })
  const refreshed = await fetch(base + '/api/admin/viewers/user-1', { headers })
  assert.equal(refreshed.status, 200)
  const body = await refreshed.json()
  assert.equal(body.user.nickname, '1234')
  assert.equal(body.user.loginBalance, 99994598)
  assert.equal(body.user.danmaku.green, 1)
  assert.equal(body.user.spends[0].text, '刷新后')
  assert.equal(body.balance, 99994400)
  assert.deepEqual(asked, ['user-1'])
  const missing = await fetch(base + '/api/admin/viewers/missing', { headers })
  assert.equal(missing.status, 404)
  server.close()
})
