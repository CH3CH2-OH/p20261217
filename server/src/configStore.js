import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { normalizeSlots } from './broadcastSchedule.js'

export function buildRtmpUrl(ingestHost, streamKey, port = Number(process.env.RTMP_PORT || 1935)) {
  return `rtmp://${ingestHost}:${port}/live/${streamKey}`
}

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

function portNumber(value, fallback) {
  const port = Number(value)
  if (Number.isInteger(port) && port >= 1 && port <= 65535) return port
  return fallback
}

function validIngestHost(value) {
  return /^[a-zA-Z0-9.-]{1,253}$/.test(value) && !value.startsWith('.') && !value.endsWith('.') && !value.includes('..')
}

function optionalSeconds(value, name) {
  if (value == null || value === '') return null
  const number = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(number) || number < 1 || number > 86400) throw new Error(name)
  return number
}

function normalizeScenes(input) {
  if (input == null || input === '') return []
  if (!Array.isArray(input) || input.length > 19) throw new Error('scenes')
  const ids = new Set()
  return input.map((item) => {
    const id = text(item?.id)
    const image = text(item?.image)
    const description = text(item?.description)
    if (!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(id) || id === 'character' || ids.has(id)) throw new Error('scenes')
    ids.add(id)
    if (!httpsUrl(image)) throw new Error('scenes')
    if (codePoints(description) < 1 || codePoints(description) > 120) throw new Error('scenes')
    return { id, image, description }
  })
}

function normalizeRtmpUrls(input) {
  if (input == null || input === '') return []
  if (!Array.isArray(input) || input.length > 4) throw new Error('extraRtmpUrls')
  return input.map((item) => {
    const value = text(item)
    let url
    try { url = new URL(value) } catch { throw new Error('extraRtmpUrls') }
    if ((url.protocol !== 'rtmp:' && url.protocol !== 'rtmps:') || !validIngestHost(url.hostname)) throw new Error('extraRtmpUrls')
    return value
  })
}

function normalizeIdle(value) {
  const raw = text(value)
  if (!raw) return { idlePrompt: '', idleActions: [] }
  const lines = raw.split(/\n/).map((line) => line.trim()).filter(Boolean)
  const weighted = lines.some((line) => line.includes('|')) || lines.length > 1
  if (!weighted) {
    if (codePoints(raw) > 500) throw new Error('idlePrompt')
    return { idlePrompt: raw, idleActions: [] }
  }
  const actions = lines.map((line) => {
    const parts = line.split('|')
    const prompt = parts[0].trim()
    const weight = parts[1] == null || parts[1].trim() === '' ? 1 : Number(parts[1].trim())
    if (!prompt || codePoints(prompt) > 500 || !Number.isInteger(weight) || weight < 1 || weight > 100) throw new Error('idlePrompt')
    return { prompt, weight }
  })
  return { idlePrompt: '', idleActions: actions }
}

function virtualOnlineCount(value, strict) {
  if (value == null || value === '') return 0
  const number = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(number) || number < 0 || number > 1000000) {
    if (strict) throw new Error('虚拟在线人数不正确')
    return 0
  }
  return number
}

function readSlots(value) {
  try {
    return normalizeSlots(value)
  } catch {
    return []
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
  const rolesFile = path.join(dataDir, 'roles.json')
  const scheduleFile = path.join(dataDir, 'schedule.json')
  const broadcastFile = path.join(dataDir, 'broadcasts.json')
  const emptySchedule = { enabled: false, startTime: '09:00', endTime: '22:00', replayUrl: '', saveVideo: false, slots: [], virtualOnline: 0 }
  let openBroadcast = null
  const emptyFunloom = { appId: '', apiBaseUrl: '', frontendBaseUrl: '', hostOrigin: '', appSecret: '' }
  const emptyGuhwoo = {
    apiKey: '', hostName: '', image: '', description: '', voice: '', persona: '', aspectRatio: 'auto',
    ingestHost: '', ingestPort: 1935, streamKey: '',
    brain: 'hosted', language: 'zh', maxDurationSeconds: null, idleTimeoutSeconds: null,
    idlePrompt: '', idleActions: [], voiceSource: 'platform', startImage: '', scenes: [], extraRtmpUrls: [],
  }

  function loadFunloom() {
    return { ...emptyFunloom, ...readJson(funloomFile, {}) }
  }
  function loadAccount() {
    return { ...emptyGuhwoo, ...readJson(guhwooFile, {}) }
  }
  function readCatalog() {
    const raw = readJson(rolesFile, { activeId: null, roles: [] })
    if (!raw || !Array.isArray(raw.roles)) return { activeId: null, roles: [] }
    return { activeId: typeof raw.activeId === 'string' ? raw.activeId : null, roles: raw.roles }
  }
  function characterOf(role) {
    return {
      hostName: role.hostName || '',
      image: role.image || '',
      description: role.description || '',
      voice: role.voice || '',
      persona: role.persona || '',
      aspectRatio: role.aspectRatio || 'auto',
      brain: role.brain || 'hosted',
      language: role.language || 'zh',
      maxDurationSeconds: role.maxDurationSeconds ?? null,
      idleTimeoutSeconds: role.idleTimeoutSeconds ?? null,
      idlePrompt: role.idlePrompt || '',
      idleActions: role.idleActions || [],
      voiceSource: role.voiceSource || 'platform',
      startImage: role.startImage || '',
      scenes: role.scenes || [],
    }
  }
  function blankCharacter() {
    return characterOf({})
  }
  function loadGuhwoo() {
    const account = loadAccount()
    const active = readCatalog().roles.find((role) => role.id === readCatalog().activeId)
    if (!active) return account
    return { ...account, ...characterOf(active) }
  }
  function writeCatalog(catalog) {
    writeJsonAtomic(rolesFile, catalog)
  }
  function coverUrl(value) {
    if (httpsUrl(value)) return value
    if (typeof value === 'string' && value.startsWith('data:image/')) return value
    return ''
  }
  function emptyProfile() {
    return { gender: '', roomTitle: '', personaLook: '', openingVoice: '', boundary: '', autoSwitch: true, replays: [], faces: [] }
  }
  function clipText(value, max, name) {
    const result = text(value)
    if (codePoints(result) > max) throw new Error(name)
    return result
  }
  function normalizeReplays(input) {
    if (!Array.isArray(input) || input.length > 8) throw new Error('replays')
    return input.map((item) => {
      const title = text(item?.title)
      const seconds = Number(item?.seconds)
      if (!title || codePoints(title) > 32 || !Number.isInteger(seconds) || seconds < 0 || seconds > 86400) throw new Error('replays')
      return { title, seconds }
    })
  }
  function normalizeFaces(input) {
    if (!Array.isArray(input) || input.length > 12) throw new Error('faces')
    let openingUsed = false
    return input.map((item) => {
      const name = text(item?.name)
      const image = text(item?.image)
      const condition = text(item?.condition)
      const maxRounds = text(item?.maxRounds) || '不限'
      if (!name || codePoints(name) > 16 || codePoints(condition) > 80 || codePoints(maxRounds) > 8) throw new Error('faces')
      if (image && !coverUrl(image)) throw new Error('faces')
      const opening = item?.opening === true && !openingUsed
      if (opening) openingUsed = true
      const targets = Array.isArray(item?.targets) ? item.targets.map((target) => text(target)).filter(Boolean).slice(0, 8) : []
      return { name, image, opening, targets, condition, maxRounds }
    })
  }
  function profileOf(role) {
    return {
      gender: role?.gender === '男' || role?.gender === '女' ? role.gender : '',
      roomTitle: text(role?.roomTitle),
      personaLook: text(role?.personaLook),
      openingVoice: text(role?.openingVoice),
      boundary: text(role?.boundary),
      autoSwitch: role?.autoSwitch !== false,
      replays: Array.isArray(role?.replays) ? role.replays : [],
      faces: Array.isArray(role?.faces) ? role.faces : [],
    }
  }
  function applyProfile(existing, input) {
    const gender = input?.gender === undefined ? (existing.gender || '') : text(input.gender)
    if (gender && gender !== '男' && gender !== '女') throw new Error('gender')
    return {
      gender,
      roomTitle: input?.roomTitle === undefined ? (existing.roomTitle || '') : clipText(input.roomTitle, 32, 'roomTitle'),
      personaLook: input?.personaLook === undefined ? (existing.personaLook || '') : clipText(input.personaLook, 500, 'personaLook'),
      openingVoice: input?.openingVoice === undefined ? (existing.openingVoice || '') : clipText(input.openingVoice, 200, 'openingVoice'),
      boundary: input?.boundary === undefined ? (existing.boundary || '') : clipText(input.boundary, 300, 'boundary'),
      autoSwitch: input?.autoSwitch === undefined ? existing.autoSwitch !== false : input.autoSwitch === true,
      replays: input?.replays === undefined ? (existing.replays || []) : normalizeReplays(input.replays),
      faces: input?.faces === undefined ? (existing.faces || []) : normalizeFaces(input.faces),
    }
  }
  function roleCard(role, activeId) {
    const image = coverUrl(role.image)
    return {
      id: role.id,
      name: role.hostName || '未命名',
      image,
      published: role.published === true,
      active: role.id === activeId,
    }
  }
  function presentRoles(catalog) {
    return { roles: catalog.roles.map((role) => roleCard(role, catalog.activeId)) }
  }
  function copyName(name) {
    const suffix = ' 副本'
    const room = 32 - [...suffix].length
    return `${[...(name || '未命名')].slice(0, room).join('')}${suffix}`
  }
  function roleFromAccount(account) {
    return {
      id: randomBytes(6).toString('hex'),
      ...characterOf(account),
      ...emptyProfile(),
      personaLook: account.persona || account.description || '',
      openingVoice: account.voice || '',
      published: guhwooReady(account),
    }
  }
  function ensureCatalog() {
    const catalog = readCatalog()
    if (catalog.roles.length > 0) return catalog
    const account = loadAccount()
    if (!account.hostName && !account.image && !account.description) return catalog
    const role = roleFromAccount(account)
    const created = { activeId: role.id, roles: [role] }
    writeCatalog(created)
    return created
  }
  function syncActiveAccount(catalog) {
    const account = loadAccount()
    const active = catalog.roles.find((role) => role.id === catalog.activeId)
    writeJsonAtomic(guhwooFile, { ...account, ...(active ? characterOf(active) : blankCharacter()) })
  }
  function applyCharacter(existing, input, published) {
    const aspectRatio = text(input?.aspectRatio) || existing.aspectRatio || 'auto'
    const brain = text(input?.brain) || existing.brain || 'hosted'
    const language = text(input?.language) || existing.language || 'zh'
    const voiceSource = text(input?.voiceSource) || existing.voiceSource || 'platform'
    const scenes = input?.scenes === undefined ? (existing.scenes || []) : normalizeScenes(input.scenes)
    const startImage = input?.startImage === undefined ? (existing.startImage || '') : text(input.startImage)
    const idle = input?.idlePrompt === undefined
      ? { idlePrompt: existing.idlePrompt || '', idleActions: existing.idleActions || [] }
      : normalizeIdle(input.idlePrompt)
    const value = {
      hostName: input?.hostName === undefined ? (existing.hostName || '') : text(input.hostName),
      image: input?.image === undefined ? (existing.image || '') : text(input.image),
      description: input?.description === undefined ? (existing.description || '') : text(input.description),
      voice: input?.voice === undefined ? (existing.voice || '') : text(input.voice),
      persona: input?.persona === undefined ? (existing.persona || '') : text(input.persona),
      aspectRatio,
      brain,
      language,
      voiceSource,
      scenes,
      startImage,
      maxDurationSeconds: input?.maxDurationSeconds === undefined ? (existing.maxDurationSeconds ?? null) : optionalSeconds(input.maxDurationSeconds, 'maxDurationSeconds'),
      idleTimeoutSeconds: input?.idleTimeoutSeconds === undefined ? (existing.idleTimeoutSeconds ?? null) : optionalSeconds(input.idleTimeoutSeconds, 'idleTimeoutSeconds'),
      idlePrompt: idle.idlePrompt,
      idleActions: idle.idleActions,
    }
    if (codePoints(value.hostName) > 32) throw new Error('hostName')
    if (value.image && !coverUrl(value.image)) throw new Error('image')
    if (codePoints(value.description) > 300) throw new Error('description')
    if (codePoints(value.voice) > 200) throw new Error('voice')
    if (codePoints(value.persona) > 500) throw new Error('persona')
    if (!['hosted', 'none'].includes(value.brain)) throw new Error('brain')
    if (!['zh', 'en', 'yue'].includes(value.language)) throw new Error('language')
    if (!['auto', '9:16', '16:9'].includes(value.aspectRatio)) throw new Error('aspectRatio')
    if (!['platform', 'client'].includes(value.voiceSource)) throw new Error('voiceSource')
    if (value.startImage && value.startImage !== 'character' && !value.scenes.some((scene) => scene.id === value.startImage)) throw new Error('startImage')
    return value
  }
  function funloomReady(value) {
    return Boolean(value.appId && value.appSecret && httpUrl(value.apiBaseUrl) && httpUrl(value.frontendBaseUrl))
  }
  function guhwooReady(value) {
    const personaOk = value.brain === 'none' || value.persona
    return Boolean(value.apiKey && httpsUrl(value.image) && value.description && value.voice && personaOk && validIngestHost(value.ingestHost) && value.streamKey)
  }

  return {
    loadGuhwoo,
    loadFunloom,
    publicFunloom() {
      const value = loadFunloom()
      if (!funloomReady(value)) return { configured: false, appId: null, hostOrigin: null }
      return { configured: true, appId: value.appId, hostOrigin: value.hostOrigin }
    },
    adminFunloom() {
      const value = loadFunloom()
      return {
        configured: funloomReady(value),
        appId: value.appId,
        apiBaseUrl: value.apiBaseUrl,
        frontendBaseUrl: value.frontendBaseUrl,
        hostOrigin: value.hostOrigin,
        appSecretMask: maskApiKey(value.appSecret),
      }
    },
    saveFunloom(input) {
      const existing = loadFunloom()
      const value = {
        appId: text(input?.appId),
        apiBaseUrl: text(input?.apiBaseUrl),
        frontendBaseUrl: text(input?.frontendBaseUrl),
        hostOrigin: text(input?.hostOrigin),
        appSecret: text(input?.appSecret) || existing.appSecret,
      }
      if (!value.appId || codePoints(value.appId) > 128) throw new Error('appId')
      if (!value.appSecret || codePoints(value.appSecret) > 512) throw new Error('appSecret')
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
        hostName: value.hostName || '',
        image: configured ? value.image : null,
        description: configured ? value.description : null,
        voice: configured ? value.voice : null,
        persona: configured ? value.persona : null,
        aspectRatio: configured ? value.aspectRatio : null,
        language: configured ? value.language : null,
        brain: configured ? value.brain : null,
        maxDurationSeconds: configured ? value.maxDurationSeconds : null,
        idleTimeoutSeconds: configured ? value.idleTimeoutSeconds : null,
        idlePrompt: configured ? value.idlePrompt : null,
        idleActions: configured ? value.idleActions : [],
        voiceSource: configured ? value.voiceSource : null,
        startImage: configured ? value.startImage : null,
        scenes: configured ? value.scenes : [],
      }
    },
    adminGuhwoo() {
      const value = loadGuhwoo()
      const configured = guhwooReady(value)
      return {
        ...this.publicGuhwoo(),
        apiKeyMask: maskApiKey(value.apiKey),
        ingestHost: value.ingestHost || '',
        ingestPort: value.ingestPort || 1935,
        rtmpUrl: configured ? buildRtmpUrl(value.ingestHost, value.streamKey, value.ingestPort || 1935) : null,
        extraRtmpUrls: value.extraRtmpUrls || [],
      }
    },
    saveGuhwoo(input) {
      const existing = loadGuhwoo()
      const aspectRatio = text(input?.aspectRatio) || 'auto'
      const brain = text(input?.brain) || 'hosted'
      const language = text(input?.language) || 'zh'
      const scenes = normalizeScenes(input?.scenes)
      const startImage = text(input?.startImage)
      const extraRtmpUrls = normalizeRtmpUrls(input?.extraRtmpUrls)
      const idle = normalizeIdle(input?.idlePrompt)
      const voiceSource = text(input?.voiceSource) || 'platform'
      const value = {
        apiKey: text(input?.apiKey) || existing.apiKey,
        hostName: text(input?.hostName),
        image: text(input?.image),
        description: text(input?.description),
        voice: text(input?.voice),
        persona: text(input?.persona),
        aspectRatio,
        brain,
        language,
        maxDurationSeconds: optionalSeconds(input?.maxDurationSeconds, 'maxDurationSeconds'),
        idleTimeoutSeconds: optionalSeconds(input?.idleTimeoutSeconds, 'idleTimeoutSeconds'),
        idlePrompt: idle.idlePrompt,
        idleActions: idle.idleActions,
        voiceSource,
        startImage,
        scenes,
        extraRtmpUrls,
        ingestHost: text(input?.ingestHost),
        ingestPort: portNumber(input?.ingestPort, existing.ingestPort || 1935),
        streamKey: existing.streamKey || randomBytes(9).toString('hex'),
      }
      if (codePoints(value.hostName) > 32) throw new Error('hostName')
      if (!value.apiKey) throw new Error('apiKey')
      if (!validIngestHost(value.ingestHost)) throw new Error('ingestHost')
      if (!httpsUrl(value.image)) throw new Error('image')
      if (codePoints(value.description) < 1 || codePoints(value.description) > 300) throw new Error('description')
      if (codePoints(value.voice) < 1 || codePoints(value.voice) > 200) throw new Error('voice')
      if (!['hosted', 'none'].includes(value.brain)) throw new Error('brain')
      if (value.brain !== 'none' && (codePoints(value.persona) < 1 || codePoints(value.persona) > 500)) throw new Error('persona')
      if (codePoints(value.persona) > 500) throw new Error('persona')
      if (!['zh', 'en', 'yue'].includes(value.language)) throw new Error('language')
      if (!['auto', '9:16', '16:9'].includes(value.aspectRatio)) throw new Error('aspectRatio')
      if (!['platform', 'client'].includes(value.voiceSource)) throw new Error('voiceSource')
      if (value.startImage && value.startImage !== 'character' && !value.scenes.some((scene) => scene.id === value.startImage)) throw new Error('startImage')
      writeJsonAtomic(guhwooFile, value)
      const catalog = readCatalog()
      const index = catalog.roles.findIndex((role) => role.id === catalog.activeId)
      if (index >= 0) {
        catalog.roles[index] = { ...catalog.roles[index], ...characterOf(value) }
        writeCatalog(catalog)
      }
      return this.adminGuhwoo()
    },
    listRoles() {
      return presentRoles(ensureCatalog())
    },
    createRole() {
      const catalog = ensureCatalog()
      catalog.roles.push({
        id: randomBytes(6).toString('hex'),
        ...blankCharacter(),
        ...emptyProfile(),
        hostName: '新角色',
        published: false,
      })
      writeCatalog(catalog)
      return presentRoles(catalog)
    },
    copyRole(id) {
      const catalog = ensureCatalog()
      const source = catalog.roles.find((role) => role.id === id)
      if (!source) throw new Error('role')
      catalog.roles.push({
        ...source,
        id: randomBytes(6).toString('hex'),
        hostName: copyName(source.hostName),
        published: false,
      })
      writeCatalog(catalog)
      return presentRoles(catalog)
    },
    deleteRole(id) {
      const catalog = ensureCatalog()
      if (!catalog.roles.some((role) => role.id === id)) throw new Error('role')
      catalog.roles = catalog.roles.filter((role) => role.id !== id)
      if (catalog.activeId === id) catalog.activeId = null
      writeCatalog(catalog)
      if (catalog.activeId) syncActiveAccount(catalog)
      else writeJsonAtomic(guhwooFile, { ...loadAccount(), ...blankCharacter() })
      return presentRoles(catalog)
    },
    roleDetail(id) {
      const catalog = ensureCatalog()
      const role = catalog.roles.find((item) => item.id === id)
      if (!role) throw new Error('role')
      const account = loadAccount()
      const readyHost = validIngestHost(account.ingestHost) && account.streamKey
      return {
        id: role.id,
        published: role.published === true,
        active: role.id === catalog.activeId,
        ...characterOf(role),
        ...profileOf(role),
        apiKeyMask: maskApiKey(account.apiKey),
        ingestHost: account.ingestHost || '',
        ingestPort: account.ingestPort || 1935,
        extraRtmpUrls: account.extraRtmpUrls || [],
        rtmpUrl: readyHost ? buildRtmpUrl(account.ingestHost, account.streamKey, account.ingestPort || 1935) : null,
      }
    },
    saveRole(id, input) {
      const catalog = ensureCatalog()
      const index = catalog.roles.findIndex((role) => role.id === id)
      if (index < 0) throw new Error('role')
      const published = input?.published === true
      const active = input?.active === true
      if (active && !published) throw new Error('published')
      const character = applyCharacter(catalog.roles[index], input, published)
      const profile = applyProfile(catalog.roles[index], input)
      if (profile.personaLook) {
        character.description = [...profile.personaLook].slice(0, 300).join('')
        character.persona = [...profile.personaLook].slice(0, 500).join('')
      }
      if (profile.openingVoice) character.voice = [...profile.openingVoice].slice(0, 200).join('')
      const account = loadAccount()
      if (text(input?.apiKey)) account.apiKey = text(input.apiKey)
      if (input && Object.prototype.hasOwnProperty.call(input, 'ingestHost')) {
        account.ingestHost = text(input.ingestHost)
        if (!validIngestHost(account.ingestHost)) throw new Error('ingestHost')
      }
      if (input && Object.prototype.hasOwnProperty.call(input, 'extraRtmpUrls')) account.extraRtmpUrls = normalizeRtmpUrls(input.extraRtmpUrls)
      if (!account.streamKey) account.streamKey = randomBytes(9).toString('hex')
      catalog.roles[index] = { ...catalog.roles[index], ...character, ...profile, published }
      if (active) catalog.activeId = id
      else if (catalog.activeId === id) catalog.activeId = null
      writeCatalog(catalog)
      writeJsonAtomic(guhwooFile, account)
      if (catalog.activeId) syncActiveAccount(catalog)
      else writeJsonAtomic(guhwooFile, { ...loadAccount(), ...blankCharacter() })
      return presentRoles(catalog)
    },
    loadSchedule() {
      const value = { ...emptySchedule, ...readJson(scheduleFile, {}) }
      const startTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.startTime) ? value.startTime : emptySchedule.startTime
      const endTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.endTime) ? value.endTime : emptySchedule.endTime
      const replayUrl = httpsUrl(text(value.replayUrl)) ? text(value.replayUrl) : ''
      const slots = readSlots(value.slots)
      const virtualOnline = virtualOnlineCount(value.virtualOnline, false)
      return { enabled: value.enabled === true, startTime, endTime, replayUrl, saveVideo: value.saveVideo === true, slots, virtualOnline }
    },
    saveSchedule(input) {
      const startTime = text(input?.startTime)
      const endTime = text(input?.endTime)
      const replayUrl = text(input?.replayUrl)
      const slots = normalizeSlots(input?.slots)
      const virtualOnline = virtualOnlineCount(input?.virtualOnline, true)
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(startTime)) throw new Error('开播时间不正确')
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(endTime)) throw new Error('关播时间不正确')
      if (startTime === endTime) throw new Error('开播时间和关播时间不能相同')
      if (replayUrl && !httpsUrl(replayUrl)) throw new Error('回放地址必须是 https')
      const value = { enabled: input?.enabled === true, startTime, endTime, replayUrl, saveVideo: input?.saveVideo === true, slots, virtualOnline }
      writeJsonAtomic(scheduleFile, value)
      return value
    },
    beginBroadcast(now = new Date()) {
      if (openBroadcast) return
      openBroadcast = { startedAt: now.toISOString() }
    },
    finishBroadcast(now = new Date(), stats = {}) {
      if (!openBroadcast) return null
      const seconds = Math.max(0, Math.round((now.getTime() - new Date(openBroadcast.startedAt).getTime()) / 1000))
      const viewers = Number.isInteger(stats.viewers) && stats.viewers > 0 ? stats.viewers : 0
      const chats = Number.isInteger(stats.chats) && stats.chats > 0 ? stats.chats : 0
      const record = { startedAt: openBroadcast.startedAt, endedAt: now.toISOString(), seconds, viewers, chats }
      const records = [record, ...this.broadcastRecords()].slice(0, 20)
      writeJsonAtomic(broadcastFile, records)
      openBroadcast = null
      return record
    },
    broadcastRecords() {
      const value = readJson(broadcastFile, [])
      if (!Array.isArray(value)) return []
      return value.filter((item) => item && item.startedAt && item.endedAt).slice(0, 20)
    },
  }
}
