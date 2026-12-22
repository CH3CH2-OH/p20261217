function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function phrases(condition) {
  const value = text(condition)
  if (!value) return []
  return [value, ...value.split(/[、，,。]/).map((item) => item.trim()).filter(Boolean)]
}

function hit(haystack, needles) {
  return needles.some((needle) => needle && haystack.includes(needle))
}

function cooldownValue(value) {
  const number = Number(value)
  return [1, 2, 3, 5].includes(number) ? number : 2
}

export function createFaceDirector(rules = {}) {
  const faces = Array.isArray(rules.faces) ? rules.faces : []
  const opening = faces.find((face) => face.opening === true) || faces[0] || null
  const byId = new Map(faces.map((face) => [face.id, face]))
  let currentId = opening?.id || ''
  let stayLeft = null
  let cooldownLeft = 0
  const enabled = rules.voiceSource !== 'client' && faces.length > 1

  function currentFace() {
    return byId.get(currentId) || opening
  }
  function sdkId(face) {
    if (!face || face.opening === true) return 'character'
    return face.id
  }
  function reachable(targetId) {
    return (currentFace()?.targets || []).includes(targetId)
  }

  return {
    currentSdkId() {
      return sdkId(currentFace())
    },
    noteImage(sdkIdValue) {
      if (sdkIdValue === 'character' || !sdkIdValue) {
        currentId = opening?.id || ''
        return
      }
      if (byId.has(sdkIdValue)) currentId = sdkIdValue
    },
    finishRound({ viewerText = '', replyText = '' } = {}) {
      if (!enabled) return null
      const cooling = cooldownLeft > 0
      if (cooling) cooldownLeft -= 1
      if (stayLeft != null) {
        stayLeft -= 1
        if (stayLeft <= 0) {
          stayLeft = null
          if (opening && reachable(opening.id) && currentId !== opening.id) return { image: 'character' }
        }
      }
      const spoken = text(viewerText)
      const reply = text(replyText)
      const named = faces.find((face) => face.id !== currentId && reachable(face.id) && spoken.includes(text(face.name)))
      if (named) {
        stayLeft = null
        return { image: sdkId(named) }
      }
      if (rules.autoSwitch === false || cooling) return null
      const auto = faces.find((face) => face.id !== currentId && reachable(face.id) && hit(`${spoken}\n${reply}`, phrases(face.condition)))
      if (!auto) return null
      const rounds = text(auto.maxRounds)
      stayLeft = !rounds || rounds === '不限' ? null : Number(rounds)
      cooldownLeft = cooldownValue(rules.autoSwitchCooldown)
      return { image: sdkId(auto) }
    },
  }
}
