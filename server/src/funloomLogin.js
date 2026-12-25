import { randomBytes } from 'node:crypto'
import { createFunloomServerClient } from '@funloom/sdk/server'
import { FunloomApiError } from '@funloom/sdk/errors'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { kkAmount } from './kkAmount.js'

function failureText(error) {
  const code = error && error.code
  if (code === 'INVALID_AUTH_CODE' || code === 'AUTH_CODE_EXPIRED' || code === 'AUTH_CODE_CONSUMED') {
    return 'Funloom 授权已失效，请重新点击登录'
  }
  if (code === 'REDIRECT_URI_NOT_ALLOWED') return 'Funloom 回调地址未在平台放行'
  if (code === 'UNAUTHORIZED' || code === 'TOKEN_EXPIRED') return 'Funloom 应用凭证无效'
  return 'Funloom 登录失败，请重试'
}

function safeAvatar(raw, apiBaseUrl) {
  const value = String(raw || '').trim()
  if (!value) return ''
  try {
    const base = apiBaseUrl.endsWith('/') ? apiBaseUrl : `${apiBaseUrl}/`
    const url = new URL(value, base)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.href
  } catch {
    return ''
  }
}

export function createFunloomLogin(store, { createClient = createFunloomServerClient, viewersFile = '', onReplaced = () => {}, onLogin = () => {}, avatarStore = null } = {}) {
  const viewers = new Map(Object.entries(viewersFile ? readJson(viewersFile, {}) : {}))
  function persist() {
    if (viewersFile) writeJsonAtomic(viewersFile, Object.fromEntries(viewers))
  }
  function remember(chatToken, profile) {
    viewers.set(chatToken, profile)
    persist()
  }
  async function localizeAvatar(raw) {
    const value = String(raw || '')
    if (!value || !avatarStore) return value
    return avatarStore.localize(value)
  }
  async function localizeSavedAvatars() {
    if (!avatarStore) return
    let changed = false
    for (const profile of viewers.values()) {
      const next = await localizeAvatar(profile?.avatarUrl)
      if (next === (profile?.avatarUrl || '')) continue
      profile.avatarUrl = next
      changed = true
    }
    if (changed) persist()
  }
  function forgetUser(id) {
    let changed = false
    for (const [token, profile] of [...viewers.entries()]) {
      if (profile?.id !== id) continue
      viewers.delete(token)
      changed = true
    }
    if (changed) persist()
  }
  function ready(value) {
    return Boolean(value.appId && value.appSecret && value.apiBaseUrl && value.frontendBaseUrl)
  }

  return {
    config() {
      const value = store.loadFunloom()
      if (!ready(value)) return { configured: false }
      return {
        configured: true,
        appId: value.appId,
        apiBaseUrl: value.apiBaseUrl,
        frontendBaseUrl: value.frontendBaseUrl,
      }
    },
    async exchange(input) {
      const value = store.loadFunloom()
      if (!ready(value)) {
        throw Object.assign(new Error('请先在管理后台填写 Funloom 登录参数'), { status: 503 })
      }
      const code = typeof input?.code === 'string' ? input.code.trim() : ''
      const externalUserId = typeof input?.externalUserId === 'string' ? input.externalUserId.trim() : ''
      if (!code || code.length > 512) throw Object.assign(new Error('没有收到 Funloom 授权码'), { status: 400 })
      if (externalUserId && (externalUserId.length > 128 || !/^[\w-]+$/.test(externalUserId))) {
        throw Object.assign(new Error('登录状态已失效，请重新点击 Funloom 登录'), { status: 400 })
      }
      const client = createClient({
        apiBaseUrl: value.apiBaseUrl,
        appId: value.appId,
        appSecret: value.appSecret,
      })
      let binding
      try {
        binding = await client.auth.exchangeCode({ code, externalUserId: externalUserId || undefined })
      } catch (error) {
        if (error instanceof FunloomApiError) {
          throw Object.assign(new Error(failureText(error)), { status: error.status >= 400 && error.status < 500 ? 400 : 502 })
        }
        throw Object.assign(new Error('Funloom 登录失败，请重试'), { status: 502 })
      }
      const id = String(binding?.link?.funloomUserId || '').trim()
      if (!id) throw Object.assign(new Error('Funloom 没有返回玩家身份'), { status: 502 })
      let nickname = ''
      let avatarUrl = ''
      if (binding.profileAccessToken) {
        try {
          const profile = await client.auth.getUserProfile(binding.profileAccessToken)
          nickname = String(profile?.nickname || '')
          avatarUrl = await localizeAvatar(safeAvatar(profile?.avatarUrl, value.apiBaseUrl))
        } catch {
          nickname = ''
          avatarUrl = ''
        }
      }
      let loginBalance = null
      try {
        const wallet = await client.wallet.getBalance({ funloomUserId: id })
        loginBalance = kkAmount(wallet?.balance)
      } catch {
        loginBalance = null
      }
      const chatToken = randomBytes(18).toString('hex')
      forgetUser(id)
      remember(chatToken, { id, nickname, avatarUrl })
      onLogin({ id, nickname, avatarUrl, loginBalance })
      onReplaced(id)
      return { id, nickname, avatarUrl, chatToken, appId: value.appId }
    },
    localizeSavedAvatars,
    clearViewers() {
      viewers.clear()
      persist()
    },
    viewer(chatToken) {
      return viewers.get(String(chatToken || '')) || null
    },
    listPlayers() {
      const seen = new Map()
      for (const profile of viewers.values()) {
        if (profile?.id) seen.set(profile.id, profile)
      }
      return [...seen.values()]
    },
    playerByNickname(nickname) {
      const name = String(nickname || '').trim()
      if (!name) return null
      const matches = [...viewers.values()].filter((profile) => String(profile?.nickname || '').trim() === name)
      const ids = [...new Set(matches.map((profile) => profile.id).filter(Boolean))]
      return ids.length === 1 ? matches.find((profile) => profile.id === ids[0]) : null
    },
  }
}
