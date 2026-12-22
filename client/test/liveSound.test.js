import test from 'node:test'
import assert from 'node:assert/strict'
import { openLiveSound, unlockLiveSound } from '../src/liveSound.js'

function fakeVideo({ muted = true, paused = false, play } = {}) {
  return {
    muted,
    defaultMuted: muted,
    paused,
    play: play || (async function play() { this.paused = false }),
  }
}

test('a playing live video is unmuted by default', async () => {
  const video = fakeVideo({ muted: true, paused: false })
  const opened = await openLiveSound(video)
  assert.equal(opened, true)
  assert.equal(video.muted, false)
  assert.equal(video.paused, false)
})

test('blocked unmuted playback keeps the picture going and reports that sound is still closed', async () => {
  const video = fakeVideo({
    muted: true,
    paused: true,
    play: async function play() {
      if (!this.muted) {
        const error = new Error('blocked')
        error.name = 'NotAllowedError'
        throw error
      }
      this.paused = false
    },
  })
  const opened = await openLiveSound(video)
  assert.equal(opened, false)
  assert.equal(video.muted, true)
  assert.equal(video.paused, false)
})

test('the next tap opens live sound after the browser blocked autoplay', async () => {
  const listeners = new Map()
  const target = {
    addEventListener(name, fn) { listeners.set(name, fn) },
    removeEventListener(name, fn) { if (listeners.get(name) === fn) listeners.delete(name) },
  }
  const video = fakeVideo({ muted: true, paused: false })
  const unlock = unlockLiveSound(video, target)
  unlock.arm()
  listeners.get('pointerdown')()
  assert.equal(video.muted, false)
  assert.equal(listeners.has('pointerdown'), false)
})
