import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/api.js'

test('role copy uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization])
    return { ok: true, json: async () => ({ roles: [] }) }
  })
  await client.copyRole('role/1')
  await client.activateRole('role/1')
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/roles/role%2F1/copy')
  assert.equal(calls[1][0], 'http://localhost:3000/api/admin/roles/role%2F1/activate')
  assert.equal(calls[1][1], 'POST')
  assert.equal(calls[0][1], 'POST')
  assert.equal(calls[0][2], 'Bearer secret')
})

test('product save uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization, options.body])
    return { ok: true, json: async () => ({ items: [] }) }
  })
  await client.saveProducts({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/products')
  assert.equal(calls[0][1], 'PUT')
  assert.equal(calls[0][2], 'Bearer secret')
  assert.match(calls[0][3], /rose/)
})

test('product refresh uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization])
    return { ok: true, json: async () => ({ items: [] }) }
  })
  await client.refreshProducts()
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/products/refresh')
  assert.equal(calls[0][1], 'POST')
  assert.equal(calls[0][2], 'Bearer secret')
})

test('recording library reads grouped admin recordings', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url) => {
    calls.push(url)
    return { ok: true, json: async () => ({ groups: [] }) }
  })
  await client.recordings()
  assert.equal(calls[0], 'http://localhost:3000/api/admin/recordings')
})

test('report review uses the admin mute route', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.body])
    return { ok: true, json: async () => ({ reports: [] }) }
  })
  await client.getReports()
  await client.muteReport('r1', { target: 'reported', minutes: 10 })
  await client.getMutes()
  await client.unmute('p/2')
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/reports')
  assert.equal(calls[1][0], 'http://localhost:3000/api/admin/reports/r1/mute')
  assert.equal(calls[1][1], 'POST')
  assert.match(calls[1][2], /reported/)
  assert.equal(calls[2][0], 'http://localhost:3000/api/admin/mutes')
  assert.equal(calls[3][0], 'http://localhost:3000/api/admin/mutes/p%2F2')
  assert.equal(calls[3][1], 'DELETE')
})

test('tms save uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization, options.body])
    return { ok: true, json: async () => ({ enabled: true, secretKeyMask: '••••-key' }) }
  })
  await client.getTms()
  await client.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat', region: 'ap-guangzhou' })
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/tms')
  assert.equal(calls[1][0], 'http://localhost:3000/api/admin/tms')
  assert.equal(calls[1][1], 'PUT')
  assert.equal(calls[1][2], 'Bearer secret')
  assert.match(calls[1][3], /live_chat/)
})

test('burn env setup posts to the admin burn env route', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method])
    return { ok: true, json: async () => ({ ready: true }) }
  })
  await client.getBurnEnv()
  await client.setupBurnEnv()
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/burn/env')
  assert.equal(calls[1][0], 'http://localhost:3000/api/admin/burn/env/setup')
  assert.equal(calls[1][1], 'POST')
})

test('viewer list uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization])
    return { ok: true, json: async () => ({ users: [] }) }
  })
  await client.listViewers()
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/viewers')
  assert.equal(calls[0][1], undefined)
  assert.equal(calls[0][2], 'Bearer secret')
})

test('viewer refresh uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization])
    return { ok: true, json: async () => ({ user: { id: 'user-1' }, balance: 10 }) }
  })
  await client.refreshViewer('user-1')
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/viewers/user-1')
  assert.equal(calls[0][1], undefined)
  assert.equal(calls[0][2], 'Bearer secret')
})

test('stats query uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization])
    return { ok: true, json: async () => ({ uv: 0, rounds: [] }) }
  })
  await client.getStats('2026-12-31', '2026-12-31')
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/stats?from=2026-12-31&to=2026-12-31')
  assert.equal(calls[0][2], 'Bearer secret')
})

test('save sends the bearer token and surfaces the field error', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.headers.authorization])
    return { ok: false, status: 400, json: async () => ({ error: 'appId' }) }
  })
  await assert.rejects(client.saveFunloom({ appId: '' }), /appId/)
  assert.equal(calls[0][1], 'Bearer secret')
})
