import { callbackProblem, viewerExternalUserId } from './funloom.js'
import { decideFunloomEntry } from './funloomEntry.js'

const bootText = document.querySelector<HTMLElement>('#boot-text')!
const bootError = document.querySelector<HTMLElement>('#boot-error')!
const playerKey = 'live.funloom.player'
const stateKey = 'live.funloom.state'
const externalKey = 'live.funloom.externalUserId'

function readStore(store: Storage, key: string) {
  try {
    return store.getItem(key) || ''
  } catch {
    return ''
  }
}

function writeStore(store: Storage, key: string, value: string) {
  try {
    store.setItem(key, value)
  } catch {
    /* 浏览器拒绝保存时继续用这次页面 */
  }
}

function dropStore(store: Storage, key: string) {
  try {
    store.removeItem(key)
  } catch {
    /* 清不掉也不阻止重新登录 */
  }
}

function readPlayer() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const value = JSON.parse(readStore(store, playerKey) || '')
      if (value && typeof value.id === 'string' && typeof value.chatToken === 'string' && typeof value.appId === 'string') return value
    } catch {
      /* 没有已保存的登录 */
    }
  }
  return null
}

function savePlayer(player: { id: string, nickname?: string, avatarUrl?: string, chatToken: string, appId?: string }) {
  const raw = JSON.stringify(player)
  writeStore(localStorage, playerKey, raw)
  writeStore(sessionStorage, playerKey, raw)
}

function clearPlayer() {
  dropStore(localStorage, playerKey)
  dropStore(sessionStorage, playerKey)
}

function rememberedExternalUserId() {
  return readStore(localStorage, externalKey) || readStore(sessionStorage, externalKey)
}

function rememberExternalUserId(id: string) {
  writeStore(localStorage, externalKey, id)
  writeStore(sessionStorage, externalKey, id)
}

async function loginConfig() {
  const response = await fetch('/api/funloom/login')
  return response.json()
}

async function currentAccount() {
  const saved = readPlayer()
  if (!saved?.chatToken) return null
  const config = await loginConfig()
  if (!config?.appId || saved.appId !== config.appId) {
    clearPlayer()
    return null
  }
  const response = await fetch('/api/funloom/me', { headers: { 'x-chat-token': saved.chatToken } })
  if (!response.ok) {
    clearPlayer()
    return null
  }
  const body = await response.json().catch(() => ({}))
  const account = { ...saved, id: body.id || saved.id, nickname: body.nickname || '', avatarUrl: body.avatarUrl || '', chatToken: saved.chatToken, appId: saved.appId }
  savePlayer(account)
  return account
}

async function finishCallback() {
  const query = new URLSearchParams(location.search)
  if (!query.get('code') && !query.get('error')) return false
  bootText.textContent = '正在登录'
  const config = await loginConfig()
  const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
  const funloom = createFunloomBrowserClient({
    appId: config.appId,
    apiBaseUrl: config.apiBaseUrl,
    frontendBaseUrl: config.frontendBaseUrl,
    window,
  })
  const result = funloom.auth.handleCallback(location.href)
  const problem = callbackProblem(result, readStore(sessionStorage, stateKey), rememberedExternalUserId())
  dropStore(sessionStorage, stateKey)
  window.history.replaceState(null, '', '/dlm?funloom=1')
  if (problem) throw new Error(problem)
  const response = await fetch('/api/funloom/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: result.code, externalUserId: rememberedExternalUserId() }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Funloom 登录失败，请重试')
  savePlayer(body)
  return true
}

async function startFunloom() {
  bootText.textContent = '正在登录'
  const config = await loginConfig()
  if (!config.configured) throw new Error('请先在管理后台填写 Funloom 登录参数')
  const externalUserId = viewerExternalUserId(rememberedExternalUserId())
  rememberExternalUserId(externalUserId)
  const state = viewerExternalUserId('').slice('viewer-'.length)
  writeStore(sessionStorage, stateKey, state)
  const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
  const funloom = createFunloomBrowserClient({
    appId: config.appId,
    apiBaseUrl: config.apiBaseUrl,
    frontendBaseUrl: config.frontendBaseUrl,
    window,
  })
  funloom.auth.openAuthorize({
    redirectUri: `${location.origin}/dlm`,
    state,
    externalUserId,
  })
}

async function enterWatch() {
  bootText.textContent = '正在确认开播状态'
  const response = await fetch('/api/live')
  if (!response.ok) throw new Error('开播状态暂时无法确认')
  location.replace('/watch')
}

async function boot() {
  bootText.textContent = '正在登录'
  const returned = await finishCallback()
  const account = await currentAccount()
  const next = decideFunloomEntry({
    forceFunloom: new URLSearchParams(location.search).get('funloom') === '1' || returned,
    account,
  })
  if (next === 'ready') {
    await enterWatch()
    return
  }
  await startFunloom()
}

boot().catch((reason) => {
  bootError.textContent = reason instanceof Error ? reason.message : 'Funloom 登录失败，请重试'
})
