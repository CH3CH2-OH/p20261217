import mpegts from 'mpegts.js'
import { playLiveFlv } from './flvPlayback.js'

export function playPlatformStream(video, url, options = {}) {
  return playLiveFlv(video, url, {
    supported: mpegts.isSupported(),
    createPlayer(streamUrl) {
      return mpegts.createPlayer(
        { type: 'flv', url: streamUrl, isLive: true },
        { enableStashBuffer: false, stashInitialSize: 128, autoCleanupSourceBuffer: true },
      )
    },
    ...options,
  })
}
