export function playLiveFlv(video, url, {
  supported,
  createPlayer,
  schedule = setTimeout,
  cancel = clearTimeout,
  onPlaying = () => {},
} = {}) {
  if (!supported) return { supported: false, stop() {} }
  video.muted = true
  let stopped = false
  let player = null
  let timer = null
  let attempt = 0
  let recovering = false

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
    Promise.resolve(current.play()).catch(() => {})
  }

  video.addEventListener('playing', played)
  start()
  return {
    supported: true,
    stop() {
      stopped = true
      video.removeEventListener('playing', played)
      if (timer) cancel(timer)
      if (player) destroy(player)
      player = null
    },
  }
}
