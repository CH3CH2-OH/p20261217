export function liveFlvConfig(isLive = true) {
  const config = {
    enableStashBuffer: false,
    stashInitialSize: 128,
    autoCleanupSourceBuffer: isLive,
  }
  if (!isLive) return config
  return {
    ...config,
    liveBufferLatencyChasing: true,
    liveBufferLatencyMaxLatency: 1.5,
    liveBufferLatencyMinRemain: 0.5,
    liveSync: true,
    liveSyncMaxLatency: 1.2,
    liveSyncTargetLatency: 0.8,
    liveSyncPlaybackRate: 1.2,
  }
}

export function playbackTarget(video) {
  const buffered = video?.buffered
  if (buffered && buffered.length) return buffered.end(buffered.length - 1)
  const current = Number(video?.currentTime)
  return Number.isFinite(current) ? current : 0
}

export function createHostSpeechSync({
  video,
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
  slack = 0.05,
} = {}) {
  let timer = null
  let epoch = 0
  const queue = []

  function media() {
    return typeof video === 'function' ? video() : video
  }

  function reached(target) {
    const current = Number(media()?.currentTime)
    if (!Number.isFinite(current) || !Number.isFinite(target)) return true
    return current + slack >= target
  }

  function pump(token) {
    if (token !== epoch) return
    timer = null
    while (queue.length && reached(queue[0].target)) queue.shift().run()
    if (queue.length) timer = schedule(() => pump(token), 50)
  }

  return {
    delay(run) {
      queue.push({ target: playbackTarget(media()), run })
      if (timer == null) pump(epoch)
    },
    reset() {
      epoch += 1
      if (timer != null) cancel(timer)
      timer = null
      queue.length = 0
    },
  }
}
