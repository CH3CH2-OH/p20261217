const TIERS = new Set(['blue', 'green', 'yellow', 'red'])

function giftText(name) {
  return `送出了${name || ''}`
}

export function overlayStateAt(timeline, atMs) {
  const empty = { screen: [], caption: null, danmaku: [], fly: null }
  if (!timeline || !Array.isArray(timeline.events)) return empty
  const at = Number(atMs) || 0
  const removed = new Set()
  const ended = new Set()
  const lines = []
  const chips = []
  let caption = null
  let fly = null
  for (const event of timeline.events) {
    if (!event || event.at > at) break
    if (event.type === 'chat.remove' && event.id) removed.add(event.id)
    if (event.type === 'danmaku.end' && event.id) ended.add(event.id)
    if (event.type === 'chat') {
      lines.push({
        id: event.id || '',
        nickname: event.nickname || '玩家',
        text: event.text || '',
        from: event.from === 'character' ? 'character' : 'viewer',
        tier: TIERS.has(event.tier) ? event.tier : '',
        kind: 'chat',
      })
    }
    if (event.type === 'gift') {
      lines.push({
        id: '',
        nickname: event.nickname || '玩家',
        text: giftText(event.name),
        from: 'viewer',
        tier: '',
        kind: 'gift',
      })
    }
    if (event.type === 'speech.start') {
      caption = {
        hostName: event.hostName || '主播',
        say: event.say || '',
        replyTo: event.replyTo?.text ? event.replyTo : null,
      }
    }
    if (event.type === 'speech.end') caption = null
    if (event.type === 'danmaku.start' && TIERS.has(event.tier)) {
      chips.push({
        id: event.id || '',
        nickname: event.nickname || '观众',
        avatarUrl: event.avatarUrl || '',
        text: event.text || '',
        tier: event.tier,
        price: Number(event.price) || 0,
        seconds: Number.isInteger(event.seconds) ? event.seconds : 0,
        sentAt: Number.isFinite(event.sentAt) ? event.sentAt : (timeline.startedAt + event.at),
        startAt: event.at,
      })
    }
  }
  const screen = lines.filter((line) => !line.id || !removed.has(line.id)).slice(-6)
  const danmaku = chips
    .filter((chip) => !ended.has(chip.id) && (!chip.id || !removed.has(chip.id)))
    .filter((chip) => chip.seconds <= 0 || at < chip.startAt + chip.seconds * 1000)
    .sort((left, right) => right.price - left.price || left.startAt - right.startAt)
    .slice(0, 20)
    .map((chip) => ({
      ...chip,
      remain: chip.seconds > 0 ? Math.max(0, chip.startAt + chip.seconds * 1000 - at) : null,
    }))
  const flying = chips.find((chip) => chip.id && at >= chip.startAt && at < chip.startAt + 420 && danmaku.some((item) => item.id === chip.id))
  if (flying) {
    fly = {
      id: flying.id,
      tier: flying.tier,
      text: `${flying.nickname} ${flying.text}`.trim(),
      progress: (at - flying.startAt) / 420,
    }
  }
  return { screen, caption, danmaku, fly }
}
