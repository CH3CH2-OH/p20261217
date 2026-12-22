export function openLiveSound(video) {
  video.muted = false
  if ('defaultMuted' in video) video.defaultMuted = false
  if (video.paused === false) return Promise.resolve(true)
  const playing = typeof video.play === 'function' ? video.play() : Promise.resolve()
  return Promise.resolve(playing).then(() => true).catch((reason) => {
    if (reason?.name !== 'NotAllowedError') return false
    video.muted = true
    const mutedPlay = typeof video.play === 'function' ? video.play() : Promise.resolve()
    return Promise.resolve(mutedPlay).catch(() => {}).then(() => false)
  })
}

export function unlockLiveSound(video, target = globalThis) {
  let armed = false
  const open = () => {
    void openLiveSound(video)
    disarm()
  }
  function disarm() {
    if (!armed) return
    armed = false
    target.removeEventListener('pointerdown', open)
    target.removeEventListener('keydown', open)
  }
  return {
    arm() {
      if (armed || video.muted === false) return
      armed = true
      target.addEventListener('pointerdown', open)
      target.addEventListener('keydown', open)
    },
    disarm,
  }
}
