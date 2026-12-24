export function liveSoundNeedsTap(ua = globalThis.navigator?.userAgent || '', platform = globalThis.navigator?.platform || '', touchPoints = globalThis.navigator?.maxTouchPoints || 0) {
  return /iPhone|iPad|iPod/.test(ua) || (platform === 'MacIntel' && touchPoints > 1)
}

function keepMutedPicture(video) {
  video.muted = true
  if ('defaultMuted' in video) video.defaultMuted = true
  const mutedPlay = typeof video.play === 'function' ? video.play() : Promise.resolve()
  return Promise.resolve(mutedPlay).catch(() => {}).then(() => false)
}

export function closeLiveSound(video) {
  video.muted = true
  if ('defaultMuted' in video) video.defaultMuted = true
  video.setAttribute?.('muted', '')
}

export function openLiveSound(video) {
  video.muted = false
  if ('defaultMuted' in video) video.defaultMuted = false
  video.removeAttribute?.('muted')
  const started = Promise.resolve(typeof video.play === 'function' ? video.play() : undefined)
  return started.then(() => {
    if (video.paused === false && video.muted === false) return true
    return keepMutedPicture(video)
  }).catch((reason) => {
    if (reason?.name !== 'NotAllowedError') return false
    return keepMutedPicture(video)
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

export function bindLiveMuteButton(button, video, { unlock, openSound, closeSound, paint } = {}) {
  button.addEventListener('pointerdown', (event) => {
    event.stopPropagation()
  })
  button.addEventListener('click', (event) => {
    event.stopPropagation()
    if (video.muted) {
      openSound?.()
      return
    }
    closeSound?.(video)
    unlock?.disarm()
    paint?.()
  })
}
