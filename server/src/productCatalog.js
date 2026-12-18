function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function points(value) {
  return [...value]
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
      enabled: choice?.enabled === true,
    }
  })
}

export function publicCatalog(merged) {
  return merged.filter((item) => item.enabled).map((item) => ({
    itemId: item.itemId,
    name: item.name,
    exchangePrice: item.exchangePrice,
    emoji: item.emoji,
  }))
}

export function normalizeChoices(inputItems, platformItems) {
  if (!Array.isArray(inputItems)) throw httpError(400, '商品不正确')
  const known = new Set(platformItems.map((item) => item.itemId))
  const seen = new Set()
  return inputItems.map((row) => {
    const itemId = typeof row?.itemId === 'string' ? row.itemId.trim() : ''
    if (!known.has(itemId) || seen.has(itemId)) throw httpError(400, '商品不正确')
    seen.add(itemId)
    const enabled = row.enabled === true
    const emoji = typeof row?.emoji === 'string' ? row.emoji.trim() : ''
    const length = points(emoji).length
    if (emoji && length > 8) throw httpError(400, '图标过长')
    if (enabled && length < 1) throw httpError(400, '请为上架商品填写图标')
    return { itemId, emoji, enabled }
  })
}
