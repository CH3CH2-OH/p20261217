import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { handlePublish } from '../src/recording.js'
import { createConfigStore } from '../src/configStore.js'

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
