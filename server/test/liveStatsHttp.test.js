import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createLiveStats } from '../src/liveStats.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

test('admin can query live stats by date range', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const liveStats = createLiveStats({
    file: path.join(root, 'data', 'liveStats.json'),
    now: () => '2026-12-31T04:00:00.000Z',
    timeZone: () => 'Asia/Shanghai',
  })
  liveStats.recordVisit({ playerId: 'user-1', ip: '' })
  liveStats.beginRound({ sessionId: 'sess-1', hostName: '主播小晚', roleId: 'role-a' })
  liveStats.recordVisit({ playerId: 'user-1', ip: '' })
  liveStats.recordDanmaku('blue')
  liveStats.recordIncome(30)
  liveStats.finishRound()
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    liveStats,
  })
  const base = await listen(server)
  const denied = await fetch(base + '/api/admin/stats?from=2026-12-31&to=2026-12-31')
  assert.equal(denied.status, 401)
  const { headers } = await adminLogin(base)
  const listed = await fetch(base + '/api/admin/stats?from=2026-12-31&to=2026-12-31', { headers })
  assert.equal(listed.status, 200)
  const body = await listed.json()
  assert.equal(body.uv, 1)
  assert.equal(body.days, 1)
  assert.equal(body.rounds[0].uniqueViewers, 1)
  assert.equal(body.rounds[0].danmaku.blue, 1)
  assert.equal(body.rounds[0].income, 30)
  const bad = await fetch(base + '/api/admin/stats?from=2026-12-31&to=2026-12-30', { headers })
  assert.equal(bad.status, 400)
  assert.equal((await bad.json()).error, '统计日期不正确')
  server.close()
})
