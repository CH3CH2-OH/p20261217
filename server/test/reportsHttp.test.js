import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createReportStore } from '../src/reportStore.js'
import { createApp, listen } from '../src/http.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reports-http-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const room = createLiveRoom({ openSession: async () => { throw new Error('unused') } })
  const reports = createReportStore({ dataDir: path.join(root, 'data') })
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room,
    voices: async () => [],
    reports,
    funloomLogin: {
      viewer: (token) => (token === 'tok' ? { id: 'p1', nickname: '甲', avatarUrl: '' } : null),
    },
  })
  const base = await listen(server)
  return { base, room, reports }
}

test('a signed-in viewer can report a public chat line', async () => {
  const { base, room, reports } = await start()
  await room.chat({ playerId: 'p2', nickname: '小北', avatarUrl: '' }, '晚上好！', '', 0, null, 'msg-1')
  const denied = await fetch(base + '/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messageId: 'msg-1', reason: '这条弹幕包含违规内容。' }),
  })
  assert.equal(denied.status, 401)
  const empty = await fetch(base + '/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-chat-token': 'tok' },
    body: JSON.stringify({ messageId: 'msg-1', reason: '  ' }),
  })
  assert.equal(empty.status, 400)
  const saved = await fetch(base + '/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-chat-token': 'tok' },
    body: JSON.stringify({ messageId: 'msg-1', reason: '这条弹幕包含违规内容。' }),
  })
  assert.equal(saved.status, 200)
  assert.deepEqual(await saved.json(), { ok: true })
  assert.equal(reports.list().length, 1)
  assert.equal(reports.list()[0].text, '晚上好！')
})
