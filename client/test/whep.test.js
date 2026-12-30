import test from 'node:test'
import assert from 'node:assert/strict'
import { retryDelay, closedReason, watchStream } from '../src/whep.js'

test('whep retry and closed reasons', () => {
  assert.equal(retryDelay({ headers: { get: () => '2' } }, 0), 2000)
  assert.equal(retryDelay({ headers: { get: () => null } }, 0), 1000)
  assert.equal(retryDelay({ headers: { get: () => null } }, 30000), null)
  assert.equal(closedReason('balance_exhausted'), '余额不足')
  assert.equal(closedReason('client'), '主播已结束')
})

class FakeMediaStream {
  constructor(tracks = []) {
    this.tracks = [...tracks]
  }
  addTrack(track) {
    if (!this.tracks.includes(track)) this.tracks.push(track)
  }
  getTracks() {
    return [...this.tracks]
  }
}

test('whep playback keeps picture and sound when tracks arrive in separate streams', async () => {
  const OriginalPeer = globalThis.RTCPeerConnection
  const OriginalStream = globalThis.MediaStream
  let peer
  globalThis.MediaStream = FakeMediaStream
  globalThis.RTCPeerConnection = class {
    constructor() {
      peer = this
      this.transceivers = []
    }
    addTransceiver(kind, init) {
      this.transceivers.push({ kind, init })
    }
    async createOffer() {
      return { type: 'offer', sdp: 'offer-sdp' }
    }
    async setLocalDescription(offer) {
      this.localDescription = offer
    }
    async setRemoteDescription() {}
    close() {}
  }

  const video = {
    srcObject: null,
    play() { return Promise.resolve() },
  }
  const fetchImpl = async () => ({
    ok: true,
    status: 201,
    headers: { get: () => null },
    text: async () => 'answer-sdp',
  })

  try {
    await watchStream(video, 'https://play.example/whep', fetchImpl)
    const picture = { kind: 'video' }
    const sound = { kind: 'audio' }
    peer.ontrack({ track: picture, streams: [new FakeMediaStream([picture])] })
    peer.ontrack({ track: sound, streams: [new FakeMediaStream([sound])] })
    const kinds = video.srcObject.getTracks().map((track) => track.kind).sort()
    assert.deepEqual(kinds, ['audio', 'video'])
  } finally {
    globalThis.RTCPeerConnection = OriginalPeer
    globalThis.MediaStream = OriginalStream
  }
})
