import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { closeQueuedSessions, unlockLiveSessions } from '../src/liveSessions.js'

function storeWithSessions() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T02:30:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_official', testApiKey: 'gw_test' })
  store.rememberLiveSession('official', 'sess_live')
  store.rememberLiveSession('official', 'sess_stuck')
  store.rememberLiveSession('roleTest', 'sess_test')
  return store
}

test('startup close removes only the sessions that actually close', async () => {
  const store = storeWithSessions()
  const closed = []
  await closeQueuedSessions({
    store,
    kind: 'official',
    apiKey: 'gw_official',
    closeSession: async (apiKey, sessionId) => {
      closed.push([apiKey, sessionId])
      return sessionId !== 'sess_stuck'
    },
  })
  assert.deepEqual(closed, [['gw_official', 'sess_live'], ['gw_official', 'sess_stuck']])
  assert.deepEqual(store.loadLiveSessions(), { official: ['sess_stuck'], roleTest: ['sess_test'] })
})

test('unlock stops both rooms, closes leftover ids, and pauses the current window', async () => {
  const store = storeWithSessions()
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '主播', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  })
  store.saveTempLive({
    source: 'role',
    roleId,
    startAt: '2026-12-21T10:30',
    endAt: '2026-12-21T12:00',
  })
  const stopped = []
  const room = {
    getState: () => ({ status: stopped.includes('official') ? 'idle' : 'live' }),
    async stop() {
      stopped.push('official')
      store.forgetLiveSession('official', 'sess_live')
    },
  }
  const roleTest = {
    getState: () => ({ status: stopped.includes('roleTest') ? 'idle' : 'live' }),
    async stop() {
      stopped.push('roleTest')
      store.forgetLiveSession('roleTest', 'sess_test')
    },
  }
  const result = await unlockLiveSessions({
    store,
    room,
    roleTest,
    now: () => new Date('2026-12-21T10:30:00+08:00'),
    closeSession: async (apiKey, sessionId) => {
      if (sessionId === 'sess_stuck') return false
      stopped.push(sessionId)
      return true
    },
  })
  assert.deepEqual(stopped, ['official', 'roleTest'])
  assert.deepEqual(store.loadLiveSessions(), { official: ['sess_stuck'], roleTest: [] })
  assert.equal(store.loadSchedule().tempLive.stopped, true)
  assert.deepEqual(result.remaining, { official: ['sess_stuck'], roleTest: [] })
})
