function muteForAutoplay(video) {
  video.muted = true
  if ('defaultMuted' in video) video.defaultMuted = true
  video.setAttribute?.('muted', '')
}

export function playLiveFlv(video, url, {
  supported,
  createPlayer,
  schedule = setTimeout,
  cancel = clearTimeout,
  onPlaying = () => {},
  autoplay = true,
} = {}) {
  if (!supported) return { supported: false, play() {}, stop() {} }
  muteForAutoplay(video)
  let stopped = false
  let player = null
  let timer = null
  let attempt = 0
  let recovering = false
  let hold = autoplay === false

  function destroy(current) {
    try { current.pause() } catch { /* already gone */ }
    try { current.unload() } catch { /* already gone */ }
    try { current.detachMediaElement() } catch { /* already gone */ }
    try { current.destroy() } catch { /* already gone */ }
  }

  function played() {
    attempt = 0
    onPlaying()
  }

  function start() {
    if (stopped) return
    recovering = false
    if (video.muted !== false) muteForAutoplay(video)
    const current = createPlayer(url)
    player = current
    current.on('error', () => {
      if (stopped || player !== current || recovering) return
      recovering = true
      destroy(current)
      if (player === current) player = null
      const delay = Math.min(1000 * (attempt + 1), 3000)
      attempt += 1
      timer = schedule(start, delay)
    })
    current.attachMediaElement(video)
    current.load()
    if (hold) {
      const freeze = () => {
        video.removeEventListener('playing', freeze)
        if (hold) video.pause()
      }
      video.addEventListener('playing', freeze)
    }
    Promise.resolve(current.play()).catch(() => {})
  }

  video.addEventListener('playing', played)
  start()
  return {
    supported: true,
    play() {
      hold = false
      if (player) Promise.resolve(player.play()).catch(() => {})
    },
    stop() {
      stopped = true
      video.removeEventListener('playing', played)
      if (timer) cancel(timer)
      if (player) destroy(player)
      player = null
    },
  }
}
