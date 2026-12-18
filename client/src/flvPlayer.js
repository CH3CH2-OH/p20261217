import mpegts from 'mpegts.js'
import { playLiveFlv } from './flvPlayback.js'

export function playPlatformStream(video, url, options = {}) {
  const { isLive = true, ...rest } = options
  return playLiveFlv(video, url, {
    supported: mpegts.isSupported(),
    createPlayer(streamUrl) {
      return mpegts.createPlayer(
        { type: 'flv', url: streamUrl, isLive },
        { enableStashBuffer: false, stashInitialSize: 128, autoCleanupSourceBuffer: isLive },
      )
    },
    ...rest,
  })
}
