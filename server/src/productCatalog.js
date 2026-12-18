function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function points(value) {
  return [...value]
}

function storedSeconds(item) {
  const seconds = item?.seconds
  return Number.isInteger(seconds) && seconds >= 0 && seconds <= 86400 ? seconds : 0
}

function choiceSeconds(row, previous) {
  if (row?.seconds === undefined || row?.seconds === null || row?.seconds === '') return storedSeconds(previous)
  const seconds = typeof row.seconds === 'string' ? Number(row.seconds.trim()) : row.seconds
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) throw httpError(400, '时长需要是 0 到 86400 的整数秒')
  return seconds
}

export function mergeCatalog(platformItems, savedItems) {
  const saved = new Map((Array.isArray(savedItems) ? savedItems : []).map((item) => [item.itemId, item]))
  return platformItems.map((item) => {
    const choice = saved.get(item.itemId)
    return {
      itemId: item.itemId,
      name: item.name,
      exchangePrice: item.exchangePrice,
      emoji: typeof choice?.emoji === 'string' ? choice.emoji : '',
      seconds: storedSeconds(choice),
      enabled: choice?.enabled === true,
    }
  })
}

export function publicCatalog(merged) {
  return merged.filter((item) => item.enabled).map((item) => ({
    itemId: item.itemId,
    name: item.name,
    exchangePrice: item.exchangePrice,
    seconds: item.seconds,
    emoji: item.emoji,
  }))
}

export function normalizeChoices(inputItems, platformItems, savedItems = []) {
  if (!Array.isArray(inputItems)) throw httpError(400, '弹幕不正确')
  const known = new Set(platformItems.map((item) => item.itemId))
  const previous = new Map((Array.isArray(savedItems) ? savedItems : []).map((item) => [item.itemId, item]))
  const seen = new Set()
  return inputItems.map((row) => {
    const itemId = typeof row?.itemId === 'string' ? row.itemId.trim() : ''
    if (!known.has(itemId) || seen.has(itemId)) throw httpError(400, '弹幕不正确')
    seen.add(itemId)
    const enabled = row.enabled === true
    const stored = typeof previous.get(itemId)?.emoji === 'string' ? previous.get(itemId).emoji : ''
    const emoji = typeof row?.emoji === 'string' ? row.emoji.trim() : stored
    if (emoji && points(emoji).length > 8) throw httpError(400, '图标过长')
    const seconds = choiceSeconds(row, previous.get(itemId))
    return { itemId, emoji, seconds, enabled }
  })
}
