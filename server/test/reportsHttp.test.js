import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createReportStore } from '../src/reportStore.js'
import { createMuteStore } from '../src/muteStore.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin, adminUsersFor } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reports-http-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto', ingestHost: '203.0.113.10', hostName: 'Aster',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: 'Aster', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  })
  const room = createLiveRoom({ openSession: async () => { throw new Error('unused') } })
  const reports = createReportStore({ dataDir: path.join(root, 'data') })
  const mutes = createMuteStore({ dataDir: path.join(root, 'data') })
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room,
    voices: async () => [],
    reports,
    mutes,
    funloomLogin: {
      viewer: (token) => (token === 'tok' ? { id: 'p1', nickname: '甲', avatarUrl: '' } : token === 'tok-2' ? { id: 'p2', nickname: '小北', avatarUrl: '' } : null),
    },
    adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  return { base, room, reports, mutes, headers }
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
  assert.equal(reports.list()[0].playerId, 'p2')
  assert.equal(reports.list()[0].hostName, 'Aster')
})

test('host speech on the public screen cannot be reported', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'reports-host-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto', ingestHost: '203.0.113.10', hostName: 'Aster',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: 'Aster', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  })
  let speak = () => {}
  const room = createLiveRoom({
    hostName: () => 'Aster',
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async () => {},
      subscribe: (fn) => { speak = () => fn({ type: 'speech.started', say: '大家好', start: 0, end: 0 }); return () => {} },
      close: async () => {},
    }),
  })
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
  await room.start(store.loadGuhwoo())
  speak()
  const hostLine = (room.getState().chats || []).find((item) => item.from === 'character')
  assert.equal(hostLine?.text, '大家好')
  const denied = await fetch(base + '/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-chat-token': 'tok' },
    body: JSON.stringify({ messageId: hostLine.id, reason: '这条弹幕包含违规内容。' }),
  })
  assert.equal(denied.status, 400)
  assert.equal((await denied.json()).error, '主播发言不能举报')
  assert.equal(reports.list().length, 0)
  await room.stop()
})

test('admin can review reports and mute the reporter or the reported viewer', async () => {
  const { base, room, reports, mutes, headers } = await start()
  await room.chat({ playerId: 'p2', nickname: '小北', avatarUrl: '' }, '晚上好！', '', 0, null, 'msg-1')
  await fetch(base + '/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-chat-token': 'tok' },
    body: JSON.stringify({ messageId: 'msg-1', reason: '这条弹幕包含违规内容。' }),
  })
  const listed = await (await fetch(base + '/api/admin/reports', { headers })).json()
  assert.equal(listed.reports.length, 1)
  assert.equal(listed.reports[0].reporterName, '甲')
  assert.equal(listed.reports[0].nickname, '小北')
  assert.equal(listed.reports[0].reason, '这条弹幕包含违规内容。')
  assert.equal(listed.reports[0].text, '晚上好！')
  assert.equal(listed.reports[0].hostName, 'Aster')
  const muted = await fetch(base + `/api/admin/reports/${listed.reports[0].id}/mute`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ target: 'reported', minutes: 10 }),
  })
  assert.equal(muted.status, 200)
  const body = await muted.json()
  assert.equal(body.report.status, 'handled')
  assert.equal(body.mute.notice, '禁止发言 10分钟，原因：因发言不当，被其他用户举报弹幕')
  assert.equal(mutes.current('p2').muted, true)
  const viewerMute = await fetch(base + '/api/mute', { headers: { 'x-chat-token': 'tok-2' } })
  assert.equal(viewerMute.status, 200)
  assert.equal((await viewerMute.json()).muted, true)
  const reporterMute = await fetch(base + `/api/admin/reports/${listed.reports[0].id}/mute`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ target: 'reporter', minutes: 30 }),
  })
  assert.equal(reporterMute.status, 200)
  assert.equal(mutes.current('p1').muted, true)
  assert.equal(reports.list()[0].status, 'handled')
  const muteList = await (await fetch(base + '/api/admin/mutes', { headers })).json()
  assert.equal(muteList.mutes.length, 2)
  assert.equal(muteList.mutes.some((item) => item.nickname === '小北' && item.minutes === 10 && item.reason === '因发言不当，被其他用户举报弹幕'), true)
  const lifted = await fetch(base + '/api/admin/mutes/p2', { method: 'DELETE', headers })
  assert.equal(lifted.status, 200)
  assert.equal((await lifted.json()).mutes.some((item) => item.playerId === 'p2'), false)
  assert.equal(mutes.current('p2').muted, false)
  assert.equal((await (await fetch(base + '/api/mute', { headers: { 'x-chat-token': 'tok-2' } })).json()).muted, false)
})
