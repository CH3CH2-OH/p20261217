import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminLoginLogs, loginIp } from '../src/adminLoginLogs.js'

function store(now = () => '2026-12-23T03:00:00.000Z') {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'admin-login-logs-')), 'adminLoginLogs.json')
  return { file, logs: createAdminLoginLogs({ file, now }) }
}

test('missing login log file is an empty list', () => {
  const { logs } = store()
  assert.deepEqual(logs.list(), [])
})

test('records keep the typed username, result, ip, and time without the password', () => {
  const { file, logs } = store()
  logs.record({ username: '  bob  ', ok: false, ip: '203.0.113.8', password: 'secret' })
  logs.record({ username: '   ', ok: false, ip: '203.0.113.9' })
  assert.deepEqual(logs.list(), [
    { username: '', ok: false, ip: '203.0.113.9', at: '2026-12-23T03:00:00.000Z' },
    { username: 'bob', ok: false, ip: '203.0.113.8', at: '2026-12-23T03:00:00.000Z' },
  ])
  assert.equal(fs.readFileSync(file, 'utf8').includes('secret'), false)
})

test('a new store reads logs written by the previous store', () => {
  const { file, logs } = store(() => '2026-12-23T03:01:00.000Z')
  logs.record({ username: 'admin', ok: true, ip: '127.0.0.1' })
  const again = createAdminLoginLogs({ file, now: () => '2026-12-23T03:02:00.000Z' })
  assert.deepEqual(again.list(), [
    { username: 'admin', ok: true, ip: '127.0.0.1', at: '2026-12-23T03:01:00.000Z' },
  ])
})

test('login logs keep only the newest 200 records', () => {
  let tick = 0
  const { logs } = store(() => `2026-12-23T03:00:${String(tick).padStart(2, '0')}.000Z`)
  for (let index = 0; index < 201; index += 1) {
    tick = index
    logs.record({ username: `user-${index}`, ok: true, ip: '127.0.0.1' })
  }
  const saved = logs.list()
  assert.equal(saved.length, 200)
  assert.equal(saved[0].username, 'user-200')
  assert.equal(saved.at(-1).username, 'user-1')
  assert.equal(saved.some((item) => item.username === 'user-0'), false)
})

test('login ip uses the first forwarded address only from localhost', () => {
  assert.equal(loginIp({
    socket: { remoteAddress: '::ffff:127.0.0.1' },
    headers: { 'x-forwarded-for': ' 203.0.113.8 , 10.0.0.1' },
  }), '203.0.113.8')
  assert.equal(loginIp({
    socket: { remoteAddress: '::1' },
    headers: { 'x-forwarded-for': '198.51.100.4' },
  }), '198.51.100.4')
  assert.equal(loginIp({
    socket: { remoteAddress: '::ffff:192.0.2.10' },
    headers: { 'x-forwarded-for': '203.0.113.8' },
  }), '192.0.2.10')
  assert.equal(loginIp({ socket: { remoteAddress: '::ffff:192.0.2.10' }, headers: {} }), '192.0.2.10')
})
