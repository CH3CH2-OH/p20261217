import test from 'node:test'
import assert from 'node:assert/strict'
import { bindLiveMuteButton, closeLiveSound, liveSoundNeedsTap, openLiveSound, unlockLiveSound } from '../src/liveSound.js'

function fakeVideo({ muted = true, paused = false, play } = {}) {
  return {
    muted,
    defaultMuted: muted,
    paused,
    play: play || (async function play() { this.paused = false }),
  }
}

test('an iPhone keeps live sound closed until the next tap', () => {
  assert.equal(liveSoundNeedsTap('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Version/26.3 Mobile/15E148 Safari/604.1'), true)
  assert.equal(liveSoundNeedsTap('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36'), false)
})

test('a playing live video is unmuted by default', async () => {
  const video = fakeVideo({ muted: true, paused: false })
  video.attrs = new Set(['muted'])
  video.removeAttribute = (name) => { video.attrs.delete(name) }
  const opened = await openLiveSound(video)
  assert.equal(opened, true)
  assert.equal(video.muted, false)
  assert.equal(video.attrs.has('muted'), false)
  assert.equal(video.paused, false)
})

test('unmuting a playing live video starts playback again so mobile sound can open', async () => {
  let plays = 0
  const video = fakeVideo({
    muted: true,
    paused: false,
    play: async function play() {
      plays += 1
      this.paused = false
    },
  })
  const opened = await openLiveSound(video)
  assert.equal(opened, true)
  assert.equal(plays, 1)
  assert.equal(video.muted, false)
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

test('unmuting that pauses playback remutes and keeps the picture going', async () => {
  const video = {
    muted: true,
    defaultMuted: true,
    paused: false,
    play: async function play() {
      if (!this.muted) {
        const error = new Error('blocked')
        error.name = 'NotAllowedError'
        throw error
      }
      this.paused = false
    },
  }
  Object.defineProperty(video, 'muted', {
    get() { return this._muted },
    set(value) {
      this._muted = value
      if (value === false) this.paused = true
    },
  })
  video._muted = true
  const opened = await openLiveSound(video)
  assert.equal(opened, false)
  assert.equal(video.muted, true)
  assert.equal(video.paused, false)
})

test('closing live sound mutes the picture and marks the video muted', () => {
  const video = fakeVideo({ muted: false, paused: false })
  video.attrs = new Set()
  video.setAttribute = (name) => { video.attrs.add(name) }
  closeLiveSound(video)
  assert.equal(video.muted, true)
  assert.equal(video.defaultMuted, true)
  assert.equal(video.attrs.has('muted'), true)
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

test('the first mute button tap opens live sound even when the next screen tap is armed', async () => {
  const docListeners = new Map()
  const documentTarget = {
    addEventListener(name, fn) { docListeners.set(name, fn) },
    removeEventListener(name, fn) { if (docListeners.get(name) === fn) docListeners.delete(name) },
  }
  const buttonListeners = new Map()
  const button = {
    addEventListener(name, fn) { buttonListeners.set(name, fn) },
  }
  const video = fakeVideo({ muted: true, paused: false })
  video.attrs = new Set(['muted'])
  video.removeAttribute = (name) => { video.attrs.delete(name) }
  video.setAttribute = (name) => { video.attrs.add(name) }
  const unlock = unlockLiveSound(video, documentTarget)
  unlock.arm()
  bindLiveMuteButton(button, video, {
    unlock,
    openSound() { void openLiveSound(video) },
    closeSound: closeLiveSound,
  })

  const pointer = {
    stopped: false,
    stopPropagation() { this.stopped = true },
  }
  buttonListeners.get('pointerdown')(pointer)
  if (!pointer.stopped) docListeners.get('pointerdown')?.()
  buttonListeners.get('click')({ stopPropagation() {} })
  await Promise.resolve()
  assert.equal(video.muted, false)
  assert.equal(video.attrs.has('muted'), false)
})
