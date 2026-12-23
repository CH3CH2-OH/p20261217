export function createReplayArm({ loadPlayer, isCurrent, startPlayback }) {
  let playback = null
  let pending = null
  let playWanted = false
  let stopped = false

  function arm() {
    if (stopped) return Promise.resolve(null)
    if (playback) return Promise.resolve(playback)
    if (pending) return pending
    pending = Promise.resolve()
      .then(() => loadPlayer())
      .then((playerModule) => {
        if (stopped || !isCurrent()) return null
        playback = startPlayback(playerModule)
        if (playWanted && playback) playback.play()
        return playback
      })
      .finally(() => { pending = null })
    return pending
  }

  function play() {
    playWanted = true
    if (playback) {
      playback.play()
      return Promise.resolve(playback)
    }
    return arm()
  }

  function stop() {
    stopped = true
    playWanted = false
    playback?.stop()
    playback = null
  }

  return { arm, play, stop }
}
