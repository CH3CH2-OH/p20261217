import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminLoginLogs } from '../src/adminLoginLogs.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const file = path.join(root, 'data', 'adminLoginLogs.json')
  let tick = 0
  const adminLoginLogs = createAdminLoginLogs({
    file,
    now: () => `2026-12-23T03:00:${String(tick++).padStart(2, '0')}.000Z`,
  })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    adminLoginLogs,
  })
  return { base: await listen(server), file }
}

test('failed and successful admin logins are recorded before the response', async () => {
  const { base, file } = await start()
  const missing = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8, 10.0.0.1' },
    body: JSON.stringify({ username: '  nobody  ', password: 'bad-secret' }),
  })
  assert.equal(missing.status, 401)
  assert.equal((await missing.json()).error, '账户或密码不正确')
  const wrong = await adminLogin(base, 'admin', 'wrong-secret')
  assert.equal(wrong.response.status, 401)
  const ok = await adminLogin(base)
  assert.equal(ok.response.status, 200)
  const denied = await fetch(base + '/api/admin/login-logs')
  assert.equal(denied.status, 401)
  const listed = await fetch(base + '/api/admin/login-logs', { headers: ok.headers })
  assert.equal(listed.status, 200)
  assert.deepEqual(await listed.json(), {
    logs: [
      { username: 'admin', ok: true, ip: '127.0.0.1', at: '2026-12-23T03:00:02.000Z' },
      { username: 'admin', ok: false, ip: '127.0.0.1', at: '2026-12-23T03:00:01.000Z' },
      { username: 'nobody', ok: false, ip: '203.0.113.8', at: '2026-12-23T03:00:00.000Z' },
    ],
  })
  const saved = fs.readFileSync(file, 'utf8')
  assert.equal(saved.includes('bad-secret'), false)
  assert.equal(saved.includes('wrong-secret'), false)
})
