import test from 'node:test'
import assert from 'node:assert/strict'
import { createHostSpeechSync, liveFlvConfig, playbackTarget } from '../src/hostSpeechSync.js'

function fakeVideo({ currentTime = 0, edge = 0 } = {}) {
  return {
    currentTime,
    buffered: {
      length: edge > 0 ? 1 : 0,
      end() { return edge },
    },
  }
}

test('live flv playback chases the live edge', () => {
  const live = liveFlvConfig(true)
  const file = liveFlvConfig(false)
  assert.equal(live.enableStashBuffer, false)
  assert.equal(live.liveBufferLatencyChasing, true)
  assert.equal(live.liveSync, true)
  assert.equal(live.liveSyncMaxLatency, 1.2)
  assert.equal(live.liveSyncTargetLatency, 0.8)
  assert.equal(file.liveSync, undefined)
  assert.equal(file.liveBufferLatencyChasing, undefined)
})

test('host speech waits until playback reaches the buffered edge', () => {
  const video = fakeVideo({ currentTime: 10, edge: 17.5 })
  const timers = []
  const shown = []
  const sync = createHostSpeechSync({
    video: () => video,
    schedule(fn) { timers.push(fn); return timers.length },
    cancel() {},
  })
  assert.equal(playbackTarget(video), 17.5)
  sync.delay(() => shown.push('host'))
  assert.deepEqual(shown, [])
  video.currentTime = 17.5
  timers[0]()
  assert.deepEqual(shown, ['host'])
})

test('host speech shows immediately when playback is already at the live edge', () => {
  const video = fakeVideo({ currentTime: 8, edge: 8.02 })
  const shown = []
  const sync = createHostSpeechSync({
    video: () => video,
    schedule() { throw new Error('should not wait') },
    cancel() {},
  })
  sync.delay(() => shown.push('now'))
  assert.deepEqual(shown, ['now'])
})

test('reset drops delayed host speech that has not reached playback', () => {
  const video = fakeVideo({ currentTime: 1, edge: 6 })
  const timers = []
  const shown = []
  const sync = createHostSpeechSync({
    video: () => video,
    schedule(fn) { timers.push(fn); return timers.length },
    cancel() {},
  })
  sync.delay(() => shown.push('late'))
  sync.reset()
  video.currentTime = 6
  timers[0]?.()
  assert.deepEqual(shown, [])
})
