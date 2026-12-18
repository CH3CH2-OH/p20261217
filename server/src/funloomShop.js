import { createFunloomServerClient } from '@funloom/sdk/server'
import { FunloomApiError } from '@funloom/sdk/errors'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { mergeCatalog, normalizeChoices, publicCatalog } from './productCatalog.js'
import { isAllowedOrigin } from './origins.js'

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
    const exchangePrice = item?.exchangePrice
    if (!itemId || !name || !Number.isInteger(exchangePrice) || exchangePrice < 0) return []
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
  function open() {
    const value = store.loadFunloom()
    if (!ready(value)) throw httpError(503, '请先在管理后台填写 Funloom 登录参数')
    return createClient({ apiBaseUrl: value.apiBaseUrl, appId: value.appId, appSecret: value.appSecret })
  }

  async function loadPlatform() {
    try {
      return platformRows(await open().app.getConfig())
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

  async function enabledItem(itemId) {
    const items = publicCatalog(mergeCatalog(await loadPlatform(), savedItems()))
    return items.find((item) => item.itemId === itemId)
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
      const { listed, result } = await buy(chatToken, body)
      return {
        balance: result.balance,
        currency: 'diamonds',
        name: result.itemName || listed.name,
        price: listed.exchangePrice,
        seconds: listed.seconds,
        tier: tierTone(listed.name),
      }
    },
  }
}
