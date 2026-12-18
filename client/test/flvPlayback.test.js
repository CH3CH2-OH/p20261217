import test from 'node:test'
import assert from 'node:assert/strict'
import { playLiveFlv } from '../src/flvPlayback.js'

function fakeVideo() {
  const listeners = new Set()
  return {
    muted: false,
    addEventListener(name, fn) { listeners.add(fn) },
    removeEventListener(name, fn) { listeners.delete(fn) },
    emitPlaying() { for (const fn of listeners) fn() },
  }
}

test('a failed live connection is retried and the video starts muted', () => {
  const video = fakeVideo()
  const players = []
  const timers = []
  const playback = playLiveFlv(video, '/media/live.flv', {
    supported: true,
    createPlayer() {
      const handlers = {}
      const player = {
        on(name, fn) { handlers[name] = fn },
        attachMediaElement() {},
        load() {},
        play() {},
        pause() {},
        unload() {},
        detachMediaElement() {},
        destroy() { player.destroyed = true },
        fail() { handlers.error() },
      }
      players.push(player)
      return player
    },
    schedule(fn) { timers.push(fn); return timers.length },
    cancel() {},
  })
  assert.equal(video.muted, true)
  assert.equal(playback.supported, true)
  players[0].fail()
  assert.equal(players[0].destroyed, true)
  assert.equal(players.length, 1)
  timers[0]()
  assert.equal(players.length, 2)
  video.emitPlaying()
  playback.stop()
  assert.equal(players[1].destroyed, true)
})

test('a replay stays paused after the first frame until play is requested', () => {
  const listeners = new Map()
  const video = {
    muted: false,
    paused: true,
    pauseCalls: 0,
    addEventListener(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name).add(fn)
    },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn) },
    pause() { this.pauseCalls += 1; this.paused = true },
    emit(name) { for (const fn of listeners.get(name) || []) fn() },
  }
  let playCalls = 0
  const playback = playLiveFlv(video, '/media/recordings/a.flv', {
    supported: true,
    autoplay: false,
    createPlayer() {
      return {
        on() {},
        attachMediaElement() {},
        load() {},
        play() { playCalls += 1 },
        pause() {},
        unload() {},
        detachMediaElement() {},
        destroy() {},
      }
    },
  })
  assert.equal(playCalls, 1)
  video.paused = false
  video.emit('playing')
  assert.equal(video.pauseCalls, 1)
  playback.play()
  video.emit('playing')
  assert.equal(video.pauseCalls, 1)
  assert.equal(playCalls, 2)
})

test('an unsupported browser does not create a player', () => {
  let created = false
  const playback = playLiveFlv({ muted: false, addEventListener() {}, removeEventListener() {} }, '/media/live.flv', {
    supported: false,
    createPlayer() { created = true },
  })
  assert.equal(playback.supported, false)
  assert.equal(created, false)
})
