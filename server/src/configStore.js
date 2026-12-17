import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'

export function maskApiKey(apiKey) {
  if (!apiKey) return null
  return `••••${apiKey.slice(-4)}`
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function codePoints(value) {
  return [...value].length
}

function httpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function httpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function originOnly(value) {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value
  } catch {
    return false
  }
}

export function createConfigStore({ dataDir, projectRoot }) {
  const funloomFile = path.join(dataDir, 'funloom.json')
  const guhwooFile = path.join(dataDir, 'guhwoo.json')
  const emptyFunloom = { appId: '', apiBaseUrl: '', frontendBaseUrl: '', hostOrigin: '' }
  const emptyGuhwoo = { apiKey: '', image: '', description: '', voice: '', persona: '', aspectRatio: 'auto' }

  function loadFunloom() {
    return { ...emptyFunloom, ...readJson(funloomFile, {}) }
  }
  function loadGuhwoo() {
    return { ...emptyGuhwoo, ...readJson(guhwooFile, {}) }
  }
  function funloomReady(value) {
    return Boolean(value.appId && httpUrl(value.apiBaseUrl) && httpUrl(value.frontendBaseUrl))
  }
  function guhwooReady(value) {
    return Boolean(value.apiKey && httpsUrl(value.image) && value.description && value.voice && value.persona)
  }

  return {
    loadGuhwoo,
    publicFunloom() {
      const value = loadFunloom()
      if (!funloomReady(value)) return { configured: false, appId: null, hostOrigin: null }
      return { configured: true, appId: value.appId, hostOrigin: value.hostOrigin }
    },
    adminFunloom() {
      const value = loadFunloom()
      return { ...value, configured: funloomReady(value) }
    },
    saveFunloom(input) {
      const value = {
        appId: text(input?.appId),
        apiBaseUrl: text(input?.apiBaseUrl),
        frontendBaseUrl: text(input?.frontendBaseUrl),
        hostOrigin: text(input?.hostOrigin),
      }
      if (!value.appId || codePoints(value.appId) > 128) throw new Error('appId')
      if (!httpUrl(value.apiBaseUrl)) throw new Error('apiBaseUrl')
      if (!httpUrl(value.frontendBaseUrl)) throw new Error('frontendBaseUrl')
      if (value.hostOrigin && !originOnly(value.hostOrigin)) throw new Error('hostOrigin')
      writeJsonAtomic(funloomFile, value)
      writeJsonAtomic(path.join(projectRoot, 'funloom.config.json'), {
        appId: value.appId,
        apiBaseUrl: value.apiBaseUrl,
        frontendBaseUrl: value.frontendBaseUrl,
      })
      return this.adminFunloom()
    },
    publicGuhwoo() {
      const value = loadGuhwoo()
      const configured = guhwooReady(value)
      return {
        configured,
        image: configured ? value.image : null,
        description: configured ? value.description : null,
        voice: configured ? value.voice : null,
        persona: configured ? value.persona : null,
        aspectRatio: configured ? value.aspectRatio : null,
        language: 'zh',
        brain: 'hosted',
      }
    },
    adminGuhwoo() {
      return { ...this.publicGuhwoo(), apiKeyMask: maskApiKey(loadGuhwoo().apiKey) }
    },
    saveGuhwoo(input) {
      const existing = loadGuhwoo()
      const aspectRatio = text(input?.aspectRatio) || 'auto'
      const value = {
        apiKey: text(input?.apiKey) || existing.apiKey,
        image: text(input?.image),
        description: text(input?.description),
        voice: text(input?.voice),
        persona: text(input?.persona),
        aspectRatio,
      }
      if (!value.apiKey) throw new Error('apiKey')
      if (!httpsUrl(value.image)) throw new Error('image')
      if (codePoints(value.description) < 1 || codePoints(value.description) > 300) throw new Error('description')
      if (codePoints(value.voice) < 1 || codePoints(value.voice) > 200) throw new Error('voice')
      if (codePoints(value.persona) < 1 || codePoints(value.persona) > 500) throw new Error('persona')
      if (!['auto', '9:16', '16:9'].includes(value.aspectRatio)) throw new Error('aspectRatio')
      writeJsonAtomic(guhwooFile, value)
      return this.adminGuhwoo()
    },
  }
}
