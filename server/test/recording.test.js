import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { handlePublish } from '../src/recording.js'
import { createConfigStore } from '../src/configStore.js'
import { shouldSaveLive } from '../src/recordPolicy.js'

test('recording starts only for this live stream when saving is enabled', () => {
  const started = []
  const deps = {
    shouldRecord: () => true,
    livePath: () => '/live/room',
    startRecord: (streamPath) => {
      started.push(streamPath)
      return { ok: true }
    },
  }
  assert.deepEqual(handlePublish({ streamPath: '/live/room' }, deps), { recorded: true })
  assert.deepEqual(started, ['/live/room'])
  assert.equal(handlePublish({ streamPath: '/live/other' }, deps).recorded, false)
  assert.equal(handlePublish({ streamPath: '/live/room' }, { ...deps, shouldRecord: () => false }).recorded, false)
  assert.deepEqual(started, ['/live/room'])
})

test('saving videos stays off until the basic setting is turned on', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.equal(store.loadSchedule().saveVideo, false)
  store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00', replayUrl: '', saveVideo: true })
  assert.equal(store.loadSchedule().saveVideo, true)
  store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00', replayUrl: '', saveVideo: false })
  assert.equal(store.loadSchedule().saveVideo, false)
  assert.equal(store.loadSchedule().virtualOnline, 0)
  store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00', virtualOnline: 12 })
  assert.equal(store.loadSchedule().virtualOnline, 12)
  assert.throws(
    () => store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00', virtualOnline: 1.5 }),
    /虚拟在线人数不正确/,
  )
})

test('scheduled lives follow the plan flag, and manual lives follow the global switch', () => {
  const now = new Date('2026-12-21T12:00:00+08:00')
  const plan = { id: 'plana', kind: 'once', roleId: 'roleA', date: '2026-12-21', startTime: '00:00', endTime: '23:59', enabled: true, recordReplay: false }
  const schedule = { saveVideo: true, timezone: 'Asia/Shanghai', plans: [plan], tempLive: null, skipMarks: [] }
  assert.equal(shouldSaveLive({ schedule, liveSource: 'role', now }), false)
  assert.equal(shouldSaveLive({ schedule: { ...schedule, plans: [{ ...plan, recordReplay: true }] }, liveSource: 'role', now }), true)
  assert.equal(shouldSaveLive({
    schedule: { ...schedule, saveVideo: true, tempLive: { source: 'role', roleId: 'roleA', startAt: '2026-12-21T11:00', endAt: '2026-12-21T13:00', stopped: false } },
    liveSource: 'role',
    now,
  }), true)
  assert.equal(shouldSaveLive({
    schedule: { ...schedule, saveVideo: false, tempLive: { source: 'tools', roleId: '', startAt: '2026-12-21T11:00', endAt: '2026-12-21T13:00', stopped: false } },
    liveSource: 'tools',
    now,
  }), false)
})
