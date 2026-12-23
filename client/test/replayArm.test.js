import test from 'node:test'
import assert from 'node:assert/strict'
import { createReplayArm } from '../src/replayArm.js'

function deferred() {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}

test('tapping play while the replay player is still loading starts playback after attach', async () => {
  const loading = deferred()
  let started = 0
  let played = 0
  const arm = createReplayArm({
    loadPlayer: () => loading.promise,
    isCurrent: () => true,
    startPlayback() {
      started += 1
      return {
        play() { played += 1 },
        stop() {},
      }
    },
  })
  const armed = arm.arm()
  const playing = arm.play()
  loading.resolve({ playPlatformStream() {} })
  await armed
  await playing
  assert.equal(started, 1)
  assert.equal(played, 1)
})

test('a discarded load does not leave the replay permanently unable to arm', async () => {
  const firstLoad = deferred()
  let current = true
  let loads = 0
  let started = 0
  const arm = createReplayArm({
    loadPlayer: () => {
      loads += 1
      return loads === 1 ? firstLoad.promise : Promise.resolve({ playPlatformStream() {} })
    },
    isCurrent: () => current,
    startPlayback() {
      started += 1
      return { play() {}, stop() {} }
    },
  })
  const first = arm.arm()
  current = false
  firstLoad.resolve({ playPlatformStream() {} })
  await first
  assert.equal(started, 0)
  current = true
  await arm.play()
  assert.equal(started, 1)
})

test('a discarded lobby clip does not attach after the player script arrives', async () => {
  const loading = deferred()
  let current = true
  let started = 0
  const arm = createReplayArm({
    loadPlayer: () => loading.promise,
    isCurrent: () => current,
    startPlayback() {
      started += 1
      return { play() {}, stop() {} }
    },
  })
  const first = arm.arm()
  current = false
  loading.resolve({ playPlatformStream() {} })
  await first
  assert.equal(started, 0)
})
