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
    if (error.code === 'EXTERNAL_USER_NOT_LINKED' || error.code === 'FUNLOOM_USER_NOT_FOUND') return httpError(401, '请先登录')
  }
  return httpError(502, 'Funloom 请求失败，请重试')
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

export function createFunloomShop(store, login, { createClient = createFunloomServerClient, productsFile, broadcast = () => {}, onContribution = () => {}, allowedOrigins = [] } = {}) {
  const balances = new Map()
  const balanceReads = new Map()
  const holds = new Map()
  let platformCache = null

  function open() {
    const value = store.loadFunloom()
    if (!ready(value)) throw httpError(503, '请先在管理后台填写 Funloom 登录参数')
    return createClient({ apiBaseUrl: value.apiBaseUrl, appId: value.appId, appSecret: value.appSecret })
  }

  async function loadPlatform() {
    try {
      const rows = platformRows(await open().app.getConfig())
      platformCache = rows
      return rows
    } catch (error) {
      throw mapError(error)
    }
  }

  function savedItems() {
    const value = readJson(productsFile, { items: [] })
    return Array.isArray(value.items) ? value.items : []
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
    if (!platformCache) await loadPlatform()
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
      const result = await open().items.exchange({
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
      return { items: mergeCatalog(await loadPlatform(), savedItems()) }
    },
    async save(input) {
      const platform = await loadPlatform()
      const choices = normalizeChoices(input?.items, platform, savedItems())
      writeJsonAtomic(productsFile, { items: choices })
      return { items: mergeCatalog(platform, choices) }
    },
    async publicList() {
      return { items: publicCatalog(mergeCatalog(await loadPlatform(), savedItems())) }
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
      holds.set(idempotencyKey, { playerId: current.id, itemId, amount: listed.exchangePrice, preview })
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
      const next = addKk(kkAmount(balances.get(current.id)) ?? 0, held.amount)
      rememberBalance(current.id, next)
      return { balance: next, currency: 'diamonds', price: held.amount }
    },
    async collectDanmaku(chatToken, body) {
      const { current, idempotencyKey } = purchaseRequest(chatToken, body)
      const held = holds.get(idempotencyKey)
      if (!held || held.playerId !== current.id) throw httpError(400, '弹幕未启用')
      try {
        const result = await open().items.exchange({
          funloomUserId: current.id,
          itemId: held.itemId,
          idempotencyKey,
        })
        holds.delete(idempotencyKey)
        if (kkAmount(result?.balance) !== null) rememberBalance(current.id, result.balance)
        onContribution({ playerId: current.id, amount: held.amount })
        return { ...held.preview, balance: kkAmount(result?.balance) ?? held.preview.balance, name: result?.itemName || held.preview.name }
      } catch (error) {
        holds.delete(idempotencyKey)
        rememberBalance(current.id, addKk(kkAmount(balances.get(current.id)) ?? 0, held.amount))
        const mapped = mapError(error)
        mapped.balance = balances.get(current.id)
        throw mapped
      }
    },
  }
}
