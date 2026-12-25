import { createFunloomServerClient } from '@funloom/sdk/server'
import { FunloomApiError } from '@funloom/sdk/errors'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { mergeCatalog, normalizeChoices, publicCatalog } from './productCatalog.js'
import { isAllowedOrigin } from './origins.js'
import { addKk, kkAmount, subKk } from './kkAmount.js'

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function ready(value) {
  return Boolean(value?.appId && value?.appSecret && value?.apiBaseUrl && value?.frontendBaseUrl)
}

function mapError(error) {
  if (error?.status && error.message && !(error instanceof FunloomApiError)) return error
  if (error instanceof FunloomApiError) {
    if (error.code === 'INSUFFICIENT_DIAMONDS') return httpError(402, '余额不足，请先充值')
    if (error.code === 'EXTERNAL_USER_NOT_LINKED' || error.code === 'FUNLOOM_USER_NOT_FOUND' || error.code === 'USER_AUTHORIZATION_REQUIRED') return httpError(401, '请先登录')
  }
  return httpError(502, 'Funloom 请求失败，请重试')
}

function transientFailure(error) {
  if (error instanceof FunloomApiError) {
    if (error.code === 'INSUFFICIENT_DIAMONDS') return false
    if (Number(error.status) >= 400 && Number(error.status) < 500) return false
  }
  if (error?.status && error.status < 500 && !(error instanceof FunloomApiError)) return false
  return true
}

function platformRows(config) {
  const items = Array.isArray(config?.items) ? config.items : []
  return items.flatMap((item) => {
    const itemId = typeof item?.itemId === 'string' ? item.itemId.trim() : ''
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    const exchangePrice = kkAmount(item?.exchangePrice)
    if (!itemId || !name || exchangePrice === null) return []
    return [{ itemId, name, exchangePrice }]
  })
}

const keyPattern = /^[A-Za-z0-9_-]{8,80}$/

function tierTone(name) {
  if (name.includes('蓝')) return 'blue'
  if (name.includes('绿')) return 'green'
  if (name.includes('黄')) return 'yellow'
  if (name.includes('红')) return 'red'
  return ''
}

export function createFunloomShop(store, login, { createClient = createFunloomServerClient, productsFile, holdsFile = '', broadcast = () => {}, onContribution = () => {}, onSpend = () => {}, allowedOrigins = [], wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), retryDelays = [800, 1600] } = {}) {
  const balances = new Map()
  const balanceReads = new Map()
  const holds = new Map()
  let platformCache = null
  if (holdsFile) {
    const saved = readJson(holdsFile, {})
    if (saved && typeof saved === 'object') {
      for (const [key, held] of Object.entries(saved)) {
        if (held && typeof held === 'object' && held.playerId && held.itemId) holds.set(key, held)
      }
    }
  }

  function persistHolds() {
    if (holdsFile) writeJsonAtomic(holdsFile, Object.fromEntries(holds))
  }

  async function exchangeItem(payload) {
    let last = null
    for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
      try {
        return await open().items.exchange(payload)
      } catch (error) {
        last = error
        if (!transientFailure(error) || attempt === retryDelays.length) throw error
        await wait(retryDelays[attempt])
      }
    }
    throw last
  }

  function noteSpend(current, held, status, extra = {}) {
    onSpend({
      playerId: current.id,
      nickname: current.nickname || '',
      key: extra.key || '',
      itemId: held.itemId,
      name: held.preview?.name || extra.name || '',
      tier: held.preview?.tier || '',
      price: held.amount,
      text: extra.text || '',
      status,
    })
  }

  function open() {
    const value = store.loadFunloom()
    if (!ready(value)) throw httpError(503, '请先在管理后台填写 Funloom 登录参数')
    return createClient({ apiBaseUrl: value.apiBaseUrl, appId: value.appId, appSecret: value.appSecret })
  }

  function readStore() {
    const value = readJson(productsFile, { items: [], platform: [] })
    return {
      items: Array.isArray(value.items) ? value.items : [],
      platform: platformRows({ items: value.platform }),
    }
  }

  function persist(items, platform) {
    writeJsonAtomic(productsFile, { items, platform })
  }

  function cachedPlatform() {
    if (platformCache) return platformCache
    const stored = readStore().platform
    if (!stored.length) return null
    platformCache = stored
    return stored
  }

  async function loadPlatform() {
    try {
      const rows = platformRows(await open().app.getConfig())
      platformCache = rows
      persist(savedItems(), rows)
      return rows
    } catch (error) {
      throw mapError(error)
    }
  }

  async function platformOrCache() {
    return cachedPlatform() || loadPlatform()
  }

  function savedItems() {
    return readStore().items
  }

  function player(chatToken) {
    const found = login.viewer(String(chatToken || ''))
    if (!found?.id) throw httpError(401, '请先登录')
    return found
  }

  function catalogItems() {
    return publicCatalog(mergeCatalog(platformCache || [], savedItems()))
  }

  async function enabledItem(itemId) {
    if (!cachedPlatform()) await loadPlatform()
    return catalogItems().find((item) => item.itemId === itemId)
  }

  function rememberBalance(playerId, balance) {
    const amount = kkAmount(balance)
    if (amount === null) return
    balances.set(playerId, amount)
  }

  function knownBalance(current) {
    if (balances.has(current.id)) return Promise.resolve(balances.get(current.id))
    let pending = balanceReads.get(current.id)
    if (!pending) {
      pending = open().wallet.getBalance({ funloomUserId: current.id }).then((balance) => {
        rememberBalance(current.id, balance.balance)
        balanceReads.delete(current.id)
        return balances.get(current.id)
      }).catch((error) => {
        balanceReads.delete(current.id)
        throw mapError(error)
      })
      balanceReads.set(current.id, pending)
    }
    return pending
  }

  function purchaseRequest(chatToken, body) {
    const current = player(chatToken)
    const itemId = typeof body?.itemId === 'string' ? body.itemId.trim() : ''
    const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
    if (!keyPattern.test(idempotencyKey)) throw httpError(400, '送礼请求不正确')
    return { current, itemId, idempotencyKey }
  }

  function quoted(listed, balance) {
    return {
      balance,
      currency: 'diamonds',
      name: listed.name,
      price: listed.exchangePrice,
      seconds: listed.seconds,
      tier: tierTone(listed.name),
    }
  }

  async function buy(chatToken, body) {
    const current = player(chatToken)
    const itemId = typeof body?.itemId === 'string' ? body.itemId.trim() : ''
    const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
    if (!keyPattern.test(idempotencyKey)) throw httpError(400, '送礼请求不正确')
    const listed = await enabledItem(itemId)
    if (!listed) throw httpError(400, '弹幕未启用')
    try {
      const result = await exchangeItem({
        funloomUserId: current.id,
        itemId,
        idempotencyKey,
      })
      onContribution({ playerId: current.id, amount: listed.exchangePrice })
      return { current, listed, result }
    } catch (error) {
      throw mapError(error)
    }
  }

  return {
    async adminList() {
      return { items: mergeCatalog(await platformOrCache(), savedItems()) }
    },
    async refresh() {
      return { items: mergeCatalog(await loadPlatform(), savedItems()) }
    },
    dropPendingHolds() {
      for (const [idempotencyKey, held] of holds) {
        noteSpend({ id: held.playerId, nickname: '' }, held, 'failed', { key: idempotencyKey })
      }
      holds.clear()
      persistHolds()
      platformCache = null
      balances.clear()
      balanceReads.clear()
    },
    async save(input) {
      const platform = await platformOrCache()
      const choices = normalizeChoices(input?.items, platform, savedItems())
      persist(choices, platform)
      return { items: mergeCatalog(platform, choices) }
    },
    async publicList() {
      return { items: publicCatalog(mergeCatalog(await platformOrCache(), savedItems())) }
    },
    async wallet(chatToken) {
      const current = player(chatToken)
      try {
        const balance = await open().wallet.getBalance({ funloomUserId: current.id })
        rememberBalance(current.id, balance.balance)
        return { balance: balance.balance, currency: balance.currency || 'diamonds' }
      } catch (error) {
        throw mapError(error)
      }
    },
    async balanceFor(funloomUserId) {
      const id = String(funloomUserId || '').trim()
      if (!id) throw httpError(400, '没有这个用户')
      try {
        const balance = await open().wallet.getBalance({ funloomUserId: id })
        rememberBalance(id, balance.balance)
        return kkAmount(balance.balance)
      } catch (error) {
        throw mapError(error)
      }
    },
    async recharge(chatToken, origin) {
      const current = player(chatToken)
      const source = typeof origin === 'string' ? origin.trim() : ''
      if (!isAllowedOrigin(source, allowedOrigins)) throw httpError(400, '充值回跳地址未放行')
      try {
        const session = await open().recharge.createSession({
          funloomUserId: current.id,
          returnUrl: `${source}/watch`,
        })
        if (!session?.sessionId || !session?.checkoutUrl) throw httpError(502, 'Funloom 请求失败，请重试')
        return { sessionId: session.sessionId, checkoutUrl: session.checkoutUrl }
      } catch (error) {
        throw mapError(error)
      }
    },
    async gift(chatToken, body) {
      const { current, listed, result } = await buy(chatToken, body)
      const nickname = String(current.nickname || '').trim() || `玩家${String(current.id).slice(0, 6)}`
      broadcast({
        type: 'gift',
        nickname,
        avatarUrl: String(current.avatarUrl || ''),
        name: result.itemName || listed.name,
        emoji: listed.emoji,
      })
      return { balance: result.balance, name: result.itemName || listed.name, emoji: listed.emoji }
    },
    async danmaku(chatToken, body) {
      await this.quoteDanmaku(chatToken, body)
      return this.collectDanmaku(chatToken, body)
    },
    async quoteDanmaku(chatToken, body) {
      const { current, itemId, idempotencyKey } = purchaseRequest(chatToken, body)
      const existing = holds.get(idempotencyKey)
      if (existing) return existing.preview
      const listed = await enabledItem(itemId)
      if (!listed) throw httpError(400, '弹幕未启用')
      await knownBalance(current)
      const available = kkAmount(balances.get(current.id))
      const price = kkAmount(listed.exchangePrice)
      if (available === null || price === null || available < price) throw httpError(402, '余额不足，请先充值')
      const next = subKk(available, price)
      rememberBalance(current.id, next)
      const preview = quoted(listed, next)
      holds.set(idempotencyKey, { playerId: current.id, chatToken: String(chatToken || ''), itemId, amount: listed.exchangePrice, preview })
      persistHolds()
      noteSpend(current, holds.get(idempotencyKey), 'quoted', { key: idempotencyKey })
      return preview
    },
    async releaseDanmaku(chatToken, body) {
      const current = player(chatToken)
      const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
      if (!keyPattern.test(idempotencyKey)) throw httpError(400, '送礼请求不正确')
      const held = holds.get(idempotencyKey)
      if (!held || held.playerId !== current.id) {
        return { balance: balances.get(current.id), currency: 'diamonds' }
      }
      holds.delete(idempotencyKey)
      persistHolds()
      const next = addKk(kkAmount(balances.get(current.id)) ?? 0, held.amount)
      rememberBalance(current.id, next)
      noteSpend(current, held, 'returned', { key: idempotencyKey })
      return { balance: next, currency: 'diamonds', price: held.amount }
    },
    async collectDanmaku(chatToken, body) {
      const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
      if (!keyPattern.test(idempotencyKey)) throw httpError(400, '送礼请求不正确')
      const held = holds.get(idempotencyKey)
      const token = String(chatToken || held?.chatToken || '')
      const found = token ? login.viewer(token) : null
      const current = found?.id ? found : (held?.playerId ? { id: held.playerId, nickname: '' } : null)
      if (!current?.id) throw httpError(401, '请先登录')
      if (!held || held.playerId !== current.id) throw httpError(400, '弹幕未启用')
      try {
        const result = await exchangeItem({
          funloomUserId: current.id,
          itemId: held.itemId,
          idempotencyKey,
        })
        holds.delete(idempotencyKey)
        persistHolds()
        if (kkAmount(result?.balance) !== null) rememberBalance(current.id, result.balance)
        onContribution({ playerId: current.id, amount: held.amount })
        noteSpend(current, held, 'charged', { key: idempotencyKey, name: result?.itemName })
        return { ...held.preview, balance: kkAmount(result?.balance) ?? held.preview.balance, name: result?.itemName || held.preview.name }
      } catch (error) {
        if (!transientFailure(error)) {
          holds.delete(idempotencyKey)
          persistHolds()
          rememberBalance(current.id, addKk(kkAmount(balances.get(current.id)) ?? 0, held.amount))
          noteSpend(current, held, 'failed', { key: idempotencyKey })
        }
        const mapped = mapError(error)
        mapped.balance = balances.get(current.id)
        throw mapped
      }
    },
    async recoverHolds() {
      const pending = [...holds.entries()]
      for (const [idempotencyKey, held] of pending) {
        try {
          await this.collectDanmaku(held.chatToken || '', { itemId: held.itemId, idempotencyKey })
        } catch {
          // Keep going so one failed Funloom charge does not block the rest.
        }
      }
    },
  }
}
