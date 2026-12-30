import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { activeOverride, currentPlan, normalizePlans, normalizeSlots, overrideConflicts, parseDateTime, planWindowEnd, validTimeZone, zonedParts } from './broadcastSchedule.js'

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

function sessionQueue(value) {
  if (Array.isArray(value)) return [...new Set(value.map(text).filter(Boolean))]
  const single = text(value)
  return single ? [single] : []
}

function codePoints(value) {
  return [...value].length
}

const faceIdPattern = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/

export function assignFaceIds(faces) {
  const used = new Set()
  return (Array.isArray(faces) ? faces : []).map((face) => {
    const current = text(face?.id)
    if (faceIdPattern.test(current) && current !== 'character' && !used.has(current)) {
      used.add(current)
      return { ...face, id: current }
    }
    let number = 1
    while (used.has(`face${number}`)) number += 1
    const id = `face${number}`
    used.add(id)
    return { ...face, id }
  })
}

export function rewriteFaceTargets(faces) {
  const list = Array.isArray(faces) ? faces : []
  const ids = new Set(list.map((face) => text(face?.id)).filter(Boolean))
  const names = new Map()
  for (const face of list) {
    const name = text(face?.name)
    if (name && !names.has(name)) names.set(name, text(face.id))
  }
  return list.map((face) => {
    const self = text(face?.id)
    const targets = []
    for (const raw of Array.isArray(face?.targets) ? face.targets : []) {
      const value = text(raw)
      const id = ids.has(value) ? value : names.get(value) || ''
      if (!id || id === self || targets.includes(id)) continue
      targets.push(id)
      if (targets.length >= 19) break
    }
    return { ...face, targets }
  })
}

function cooldownValue(value) {
  const number = Number(value)
  return [1, 2, 3, 5].includes(number) ? number : 2
}

export function liveScenesFromFaces(faces) {
  const assigned = assignFaceIds(ensureCharacterFace({ faces, image: '' }).faces)
  const scenes = assigned.filter((face) => face.opening !== true && text(face.image)).map((face) => ({
    id: face.id,
    image: text(face.image),
    description: text(face.name) || '差分',
  }))
  if (scenes.length > 19) throw new Error('差分图片最多 19 张')
  return { faces: assigned, scenes, startImage: '' }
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

function coverUrl(value) {
  if (httpsUrl(value)) return value
  if (typeof value === 'string' && value.startsWith('data:image/')) return value
  return ''
}

function blankCharacterFace() {
  return { id: '', name: '差分1', image: '', opening: true, targets: [], condition: '', maxRounds: '不限' }
}

function openingFace(faces) {
  const list = Array.isArray(faces) ? faces : []
  return list.find((face) => face.opening === true) || list[0] || null
}

function normalizeMaxRounds(value) {
  const raw = text(value)
  if (!raw || raw === '不限') return '不限'
  if (!/^[1-9]\d*$/.test(raw)) throw new Error('faces')
  const number = Number(raw)
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('faces')
  return String(number)
}

function ensureCharacterFace(role, previousFaces) {
  const faces = Array.isArray(role?.faces) ? role.faces.map((face) => ({ ...face })) : []
  if (faces.length === 0) faces.push(blankCharacterFace())
  let openingUsed = false
  for (const face of faces) {
    const opening = face.opening === true && !openingUsed
    face.opening = opening
    if (opening) openingUsed = true
  }
  if (!openingUsed) faces[0].opening = true
  const opening = openingFace(faces)
  const previousOpening = openingFace(previousFaces)
  const canMigrate = !previousOpening || !text(previousOpening.image)
  if (canMigrate && opening && !text(opening.image) && coverUrl(role?.image)) opening.image = text(role.image)
  if (previousFaces !== undefined && opening && !text(opening.image) && faces.some((face) => text(face.image))) {
    throw new Error('开场差分还没有图片')
  }
  const assigned = rewriteFaceTargets(assignFaceIds(faces))
  role.faces = assigned
  role.image = text(openingFace(assigned)?.image)
  return role
}

function ingestPortValue(value, fallback) {
  if (value == null || value === '') return fallback
  const port = Number(value)
  if (Number.isInteger(port) && port >= 1 && port <= 65535) return port
  throw new Error('ingestPort')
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

function optionalReplyLines(value, name) {
  if (value == null || value === '') return null
  const number = typeof value === 'number' ? value : Number(String(value).trim())
  if (!Number.isInteger(number) || number < 0 || number > 20) throw new Error(name)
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

export function createConfigStore({ dataDir, projectRoot, now = () => new Date() }) {
  const funloomFile = path.join(dataDir, 'funloom.json')
  const tmsFile = path.join(dataDir, 'tms.json')
  const guhwooFile = path.join(dataDir, 'guhwoo.json')
  const liveSessionsFile = path.join(dataDir, 'liveSessions.json')
  const toolsFile = path.join(dataDir, 'toolsGuhwoo.json')
  const rolesFile = path.join(dataDir, 'roles.json')
  const scheduleFile = path.join(dataDir, 'schedule.json')
  const broadcastFile = path.join(dataDir, 'broadcasts.json')
  const emptySchedule = { enabled: false, startTime: '09:00', endTime: '22:00', replayUrl: '', exitUrl: '', saveVideo: false, recordBurn: false, slots: [], virtualOnline: 0, timezone: 'Asia/Shanghai', plans: [], pausedUntil: null, manualHold: false, tempLive: null, skipMarks: [] }
  let openBroadcast = null
  const emptyFunloom = { appId: '', apiBaseUrl: '', frontendBaseUrl: '', hostOrigin: '', appSecret: '' }
  const emptyTms = { enabled: false, secretId: '', secretKey: '', bizType: '', region: 'ap-guangzhou' }
  function loadTms() {
    const saved = { ...emptyTms, ...readJson(tmsFile, {}) }
    return {
      enabled: saved.enabled === true,
      secretId: text(saved.secretId),
      secretKey: text(saved.secretKey),
      bizType: text(saved.bizType),
      region: text(saved.region) || 'ap-guangzhou',
    }
  }
  const emptyGuhwoo = {
    apiKey: '', testApiKey: '', testStreamKey: '', hostName: '', image: '', description: '', voice: '', persona: '', aspectRatio: 'auto',
    ingestHost: '', ingestPort: 1935, streamKey: '',
    brain: 'hosted', maxDurationSeconds: null, idleTimeoutSeconds: null,
    idlePrompt: '', idleActions: [], voiceSource: 'platform', startImage: '', scenes: [], extraRtmpUrls: [],
  }

  function readFunloomProfile(raw) {
    const value = raw && typeof raw === 'object' ? raw : {}
    return {
      appId: text(value.appId),
      apiBaseUrl: text(value.apiBaseUrl),
      frontendBaseUrl: text(value.frontendBaseUrl),
      hostOrigin: text(value.hostOrigin),
      appSecret: text(value.appSecret),
    }
  }
  function loadFunloomDoc() {
    const saved = readJson(funloomFile, {})
    if (saved && (saved.official || saved.test || saved.active)) {
      return {
        active: saved.active === 'test' ? 'test' : 'official',
        official: readFunloomProfile(saved.official),
        test: readFunloomProfile(saved.test),
      }
    }
    return {
      active: 'official',
      official: readFunloomProfile(saved),
      test: { ...emptyFunloom },
    }
  }
  function loadFunloom() {
    const doc = loadFunloomDoc()
    return { ...doc[doc.active] }
  }
  function funloomBlank(value) {
    return !value.appId && !value.appSecret && !value.apiBaseUrl && !value.frontendBaseUrl && !value.hostOrigin
  }
  function readFunloomInput(input, existing) {
    return {
      appId: text(input?.appId),
      apiBaseUrl: text(input?.apiBaseUrl),
      frontendBaseUrl: text(input?.frontendBaseUrl),
      hostOrigin: text(input?.hostOrigin),
      appSecret: text(input?.appSecret) || existing.appSecret,
    }
  }
  function validateFunloomProfile(value, label) {
    if (funloomBlank(value)) return value
    if (!value.appId || codePoints(value.appId) > 128) throw new Error(`${label}.appId`)
    if (!value.appSecret || codePoints(value.appSecret) > 512) throw new Error(`${label}.appSecret`)
    if (!httpUrl(value.apiBaseUrl)) throw new Error(`${label}.apiBaseUrl`)
    if (!httpUrl(value.frontendBaseUrl)) throw new Error(`${label}.frontendBaseUrl`)
    if (value.hostOrigin && !originOnly(value.hostOrigin)) throw new Error(`${label}.hostOrigin`)
    return value
  }
  function adminFunloomProfile(value) {
    return {
      configured: funloomReady(value),
      appId: value.appId,
      apiBaseUrl: value.apiBaseUrl,
      frontendBaseUrl: value.frontendBaseUrl,
      hostOrigin: value.hostOrigin,
      appSecretMask: maskApiKey(value.appSecret),
    }
  }
  function loadAccount() {
    return { ...emptyGuhwoo, ...readJson(guhwooFile, {}) }
  }
  function accountBasics(account = loadAccount()) {
    return {
      apiKey: account.apiKey || '',
      testApiKey: account.testApiKey || '',
      testStreamKey: account.testStreamKey || '',
      ingestHost: account.ingestHost || '',
      ingestPort: account.ingestPort || 1935,
      streamKey: account.streamKey || '',
      extraRtmpUrls: account.extraRtmpUrls || [],
    }
  }
  function writeAccount(account) {
    writeJsonAtomic(guhwooFile, {
      apiKey: account.apiKey || '',
      testApiKey: account.testApiKey || '',
      testStreamKey: account.testStreamKey || '',
      ingestHost: account.ingestHost || '',
      ingestPort: account.ingestPort || 1935,
      streamKey: account.streamKey || '',
      extraRtmpUrls: account.extraRtmpUrls || [],
    })
  }
  function loadToolsCharacter() {
    const stored = readJson(toolsFile, null)
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      return { ...blankCharacter(), extraRtmpUrls: [], ...characterOf(stored), extraRtmpUrls: Array.isArray(stored.extraRtmpUrls) ? stored.extraRtmpUrls : [] }
    }
    const account = loadAccount()
    const migrated = { ...characterOf(account), extraRtmpUrls: account.extraRtmpUrls || [] }
    if (account.hostName || account.image || account.description) writeJsonAtomic(toolsFile, migrated)
    return migrated
  }
  let catalogCache = null
  function readCatalog() {
    if (catalogCache) return catalogCache
    const raw = readJson(rolesFile, { activeId: null, roles: [] })
    catalogCache = !raw || !Array.isArray(raw.roles)
      ? { activeId: null, roles: [] }
      : { activeId: typeof raw.activeId === 'string' ? raw.activeId : null, roles: raw.roles }
    return catalogCache
  }
  function characterOf(role) {
    return {
      hostName: role.hostName || '',
      image: role.image || '',
      description: role.description || '',
      voice: role.voice || '',
      gender: role.gender === '男' || role.gender === '女' ? role.gender : '',
      persona: role.persona || '',
      aspectRatio: role.aspectRatio || 'auto',
      brain: role.brain || 'hosted',
      maxDurationSeconds: role.maxDurationSeconds ?? null,
      idleTimeoutSeconds: role.idleTimeoutSeconds ?? null,
      idlePrompt: role.idlePrompt || '',
      idleActions: role.idleActions || [],
      voiceSource: role.voiceSource || 'platform',
      startImage: role.startImage || '',
      scenes: role.scenes || [],
      minReplyLines: role.minReplyLines ?? null,
      maxReplyLines: role.maxReplyLines ?? null,
    }
  }
  function blankCharacter() {
    return characterOf({})
  }
  function persistCharacterFaces(catalog) {
    let changed = false
    for (const role of catalog.roles) {
      const before = JSON.stringify({ image: role.image || '', faces: role.faces || [] })
      ensureCharacterFace(role)
      if (JSON.stringify({ image: role.image || '', faces: role.faces || [] }) !== before) changed = true
    }
    if (changed) writeCatalog(catalog)
    return catalog
  }
  function loadOfficialGuhwoo() {
    const account = loadAccount()
    const catalog = persistCharacterFaces(readCatalog())
    const active = catalog.roles.find((role) => role.id === catalog.activeId)
    return { ...accountBasics(account), extraRtmpUrls: account.extraRtmpUrls || [], ...characterOf(active || {}), openingVoice: text(active?.openingVoice) }
  }
  function loadToolsGuhwoo() {
    const tools = loadToolsCharacter()
    return { ...accountBasics(), ...tools }
  }
  function loadGuhwoo() {
    return loadOfficialGuhwoo()
  }
  function writeCatalog(catalog) {
    catalogCache = catalog
    writeJsonAtomic(rolesFile, catalog)
  }
  function emptyProfile() {
    return { gender: '', roomTitle: '', personaLook: '', openingVoice: '', boundary: '', autoSwitch: true, autoSwitchCooldown: 2, replays: [], faces: [blankCharacterFace()] }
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
  function facePicturePath(roleId, faceId) {
    return `/api/admin/roles/${roleId}/faces/${faceId}`
  }
  function restoreFaceImage(roleId, existingFaces, faceId, image) {
    if (!image.startsWith('/api/admin/roles/')) return image
    if (!roleId || !faceId || image !== facePicturePath(roleId, faceId)) throw new Error('faces')
    const found = (Array.isArray(existingFaces) ? existingFaces : []).find((face) => face.id === faceId)
    return text(found?.image)
  }
  function keptHttpsFace(image, existingFaces, faceId, existingCover) {
    if (!httpsUrl(image)) return false
    const found = (Array.isArray(existingFaces) ? existingFaces : []).find((face) => face.id && face.id === faceId)
    if (found && text(found.image) === image) return true
    return Boolean(existingCover && image === existingCover)
  }
  function normalizeFaces(input, existingFaces, roleId, existingCover) {
    if (!Array.isArray(input)) throw new Error('faces')
    const source = input.length ? input : [blankCharacterFace()]
    const faces = source.map((item) => {
      const name = text(item?.name) || '差分'
      const id = text(item?.id)
      const image = restoreFaceImage(roleId, existingFaces, id, text(item?.image))
      const condition = text(item?.condition)
      const maxRounds = normalizeMaxRounds(item?.maxRounds)
      if (!name || codePoints(name) > 16 || codePoints(condition) > 80) throw new Error('faces')
      if (image && !image.startsWith('data:image/') && !keptHttpsFace(image, existingFaces, id, existingCover)) throw new Error('faces')
      const opening = item?.opening === true
      const targets = Array.isArray(item?.targets) ? item.targets.map((target) => text(target)).filter(Boolean).slice(0, 19) : []
      return { id, name, image, opening, targets, condition, maxRounds }
    })
    return assignFaceIds(faces)
  }
  function profileOf(role) {
    return {
      gender: role?.gender === '男' || role?.gender === '女' ? role.gender : '',
      roomTitle: text(role?.roomTitle),
      personaLook: text(role?.personaLook),
      openingVoice: text(role?.openingVoice),
      boundary: text(role?.boundary),
      autoSwitch: role?.autoSwitch !== false,
      autoSwitchCooldown: cooldownValue(role?.autoSwitchCooldown),
      replays: Array.isArray(role?.replays) ? role.replays : [],
      faces: Array.isArray(role?.faces) ? role.faces : [],
    }
  }
  function applyProfile(existing, input, roleId) {
    const gender = input?.gender === undefined ? (existing.gender || '') : text(input.gender)
    if (gender && gender !== '男' && gender !== '女') throw new Error('gender')
    return {
      gender,
      roomTitle: input?.roomTitle === undefined ? (existing.roomTitle || '') : clipText(input.roomTitle, 32, 'roomTitle'),
      personaLook: input?.personaLook === undefined ? (existing.personaLook || '') : clipText(input.personaLook, 500, 'personaLook'),
      openingVoice: input?.openingVoice === undefined ? (existing.openingVoice || '') : clipText(input.openingVoice, 200, 'openingVoice'),
      boundary: input?.boundary === undefined ? (existing.boundary || '') : clipText(input.boundary, 300, 'boundary'),
      autoSwitch: input?.autoSwitch === undefined ? existing.autoSwitch !== false : input.autoSwitch === true,
      autoSwitchCooldown: input?.autoSwitchCooldown === undefined ? cooldownValue(existing.autoSwitchCooldown) : cooldownValue(input.autoSwitchCooldown),
      replays: input?.replays === undefined ? (existing.replays || []) : normalizeReplays(input.replays),
      faces: input?.faces === undefined ? (existing.faces || []) : normalizeFaces(input.faces, existing.faces, roleId, existing.image),
    }
  }
  function roleCard(role, activeId) {
    const opening = openingFace(role.faces)
    const raw = coverUrl(role.image)
    const image = raw.startsWith('data:image/') && opening?.id
      ? facePicturePath(role.id, opening.id)
      : raw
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
    writeJsonAtomic(guhwooFile, { ...accountBasics(account), extraRtmpUrls: account.extraRtmpUrls || [] })
    return created
  }
  function syncActiveAccount(catalog) {
    const account = loadAccount()
    writeJsonAtomic(guhwooFile, { ...accountBasics(account), extraRtmpUrls: account.extraRtmpUrls || [] })
  }
  function publishedRoleIds(catalog) {
    return new Set((catalog.roles || []).filter((role) => role.published === true).map((role) => role.id))
  }
  function publishedRawPlans(plans, catalog) {
    const ids = publishedRoleIds(catalog)
    return (Array.isArray(plans) ? plans : []).filter((plan) => ids.has(String(plan?.roleId || '').trim()))
  }
  function readPublishedPlans(plans, catalog) {
    try {
      return normalizePlans(publishedRawPlans(plans, catalog))
    } catch {
      return []
    }
  }
  function dropUnpublishedPlans() {
    const raw = readJson(scheduleFile, null)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Array.isArray(raw.plans)) return
    const kept = readPublishedPlans(raw.plans, readCatalog())
    if (kept.length === raw.plans.length) return
    writeJsonAtomic(scheduleFile, { ...raw, plans: kept })
  }
  function clearLegacyBroadcastWindow() {
    const raw = readJson(scheduleFile, null)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    const slots = Array.isArray(raw.slots) ? raw.slots : []
    if (raw.enabled !== true && slots.length === 0) return
    writeJsonAtomic(scheduleFile, { ...raw, enabled: false, slots: [] })
  }
  clearLegacyBroadcastWindow()
  function applyCharacter(existing, input, published) {
    const aspectRatio = text(input?.aspectRatio) || existing.aspectRatio || 'auto'
    const brain = text(input?.brain) || existing.brain || 'hosted'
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
      voiceSource,
      scenes,
      startImage,
      maxDurationSeconds: input?.maxDurationSeconds === undefined ? (existing.maxDurationSeconds ?? null) : optionalSeconds(input.maxDurationSeconds, 'maxDurationSeconds'),
      idleTimeoutSeconds: input?.idleTimeoutSeconds === undefined ? (existing.idleTimeoutSeconds ?? null) : optionalSeconds(input.idleTimeoutSeconds, 'idleTimeoutSeconds'),
      idlePrompt: idle.idlePrompt,
      idleActions: idle.idleActions,
      minReplyLines: input?.minReplyLines === undefined ? (existing.minReplyLines ?? null) : optionalReplyLines(input.minReplyLines, 'minReplyLines'),
      maxReplyLines: input?.maxReplyLines === undefined ? (existing.maxReplyLines ?? null) : optionalReplyLines(input.maxReplyLines, 'maxReplyLines'),
    }
    if (codePoints(value.hostName) > 32) throw new Error('hostName')
    if (value.image && !coverUrl(value.image)) throw new Error('image')
    if (codePoints(value.description) > 300) throw new Error('description')
    if (codePoints(value.voice) > 200) throw new Error('voice')
    if (codePoints(value.persona) > 500) throw new Error('persona')
    if (!['hosted', 'none'].includes(value.brain)) throw new Error('brain')
    if (!['auto', '9:16', '16:9'].includes(value.aspectRatio)) throw new Error('aspectRatio')
    if (!['platform', 'client'].includes(value.voiceSource)) throw new Error('voiceSource')
    if (value.startImage && value.startImage !== 'character' && !value.scenes.some((scene) => scene.id === value.startImage)) throw new Error('startImage')
    if (value.minReplyLines != null && value.maxReplyLines != null) {
      if (value.minReplyLines > value.maxReplyLines) throw new Error('minReplyLines')
      if ((value.minReplyLines === 0) !== (value.maxReplyLines === 0)) throw new Error('minReplyLines')
    }
    return value
  }
  function funloomReady(value) {
    return Boolean(value.appId && value.appSecret && httpUrl(value.apiBaseUrl) && httpUrl(value.frontendBaseUrl))
  }
  function guhwooReady(value) {
    const personaOk = value.brain === 'none' || value.persona
    return Boolean(value.apiKey && httpsUrl(value.image) && value.description && value.voice && personaOk && validIngestHost(value.ingestHost) && value.streamKey)
  }
  function officialReady(value) {
    const personaOk = value.brain === 'none' || value.persona
    return Boolean(value.apiKey && coverUrl(value.image) && value.description && value.voice && personaOk && validIngestHost(value.ingestHost) && value.streamKey)
  }

  return {
    now,
    loadGuhwoo,
    loadOfficialGuhwoo,
    loadToolsGuhwoo,
    loadFunloom,
    loadLiveSessions() {
      const saved = readJson(liveSessionsFile, {})
      return { official: sessionQueue(saved.official), roleTest: sessionQueue(saved.roleTest) }
    },
    rememberLiveSession(kind, sessionId) {
      const id = text(sessionId)
      if ((kind !== 'official' && kind !== 'roleTest') || !id) return this.loadLiveSessions()
      const saved = this.loadLiveSessions()
      if (!saved[kind].includes(id)) saved[kind].push(id)
      writeJsonAtomic(liveSessionsFile, saved)
      return saved
    },
    forgetLiveSession(kind, sessionId) {
      const id = text(sessionId)
      if (kind !== 'official' && kind !== 'roleTest') return this.loadLiveSessions()
      const saved = this.loadLiveSessions()
      saved[kind] = saved[kind].filter((item) => item !== id)
      writeJsonAtomic(liveSessionsFile, saved)
      return saved
    },
    publicFunloom() {
      const value = loadFunloom()
      if (!funloomReady(value)) return { configured: false, appId: null, hostOrigin: null }
      return { configured: true, appId: value.appId, hostOrigin: value.hostOrigin }
    },
    adminFunloom() {
      const doc = loadFunloomDoc()
      const current = doc[doc.active]
      return {
        configured: funloomReady(current),
        active: doc.active,
        official: adminFunloomProfile(doc.official),
        test: adminFunloomProfile(doc.test),
      }
    },
    saveFunloom(input, hooks = {}) {
      const existing = loadFunloomDoc()
      const official = validateFunloomProfile(readFunloomInput(input?.official, existing.official), '正式')
      const test = validateFunloomProfile(readFunloomInput(input?.test, existing.test), '测试')
      const active = input?.active === 'test' ? 'test' : input?.active === 'official' ? 'official' : ''
      if (!active) throw new Error('请选择当前使用正式还是测试')
      const chosen = active === 'test' ? test : official
      if (!funloomReady(chosen)) {
        if (active !== existing.active) throw new Error('请先填完整目标配置')
        throw new Error('当前使用的配置必须完整')
      }
      const switched = active !== existing.active
      if (switched) hooks.beforeSwitch?.()
      writeJsonAtomic(funloomFile, { active, official, test })
      writeJsonAtomic(path.join(projectRoot, 'funloom.config.json'), {
        appId: chosen.appId,
        apiBaseUrl: chosen.apiBaseUrl,
        frontendBaseUrl: chosen.frontendBaseUrl,
      })
      return { ...this.adminFunloom(), switched }
    },
    publicGuhwoo() {
      const value = loadOfficialGuhwoo()
      const configured = officialReady(value)
      return {
        configured,
        hostName: value.hostName || '',
        image: configured ? value.image : null,
        description: configured ? value.description : null,
        voice: configured ? value.voice : null,
        persona: configured ? value.persona : null,
        aspectRatio: configured ? value.aspectRatio : null,
        brain: configured ? value.brain : null,
        maxDurationSeconds: configured ? value.maxDurationSeconds : null,
        idleTimeoutSeconds: configured ? value.idleTimeoutSeconds : null,
        idlePrompt: configured ? value.idlePrompt : null,
        idleActions: configured ? value.idleActions : [],
        voiceSource: configured ? value.voiceSource : null,
        startImage: configured ? value.startImage : null,
        scenes: configured ? value.scenes : [],
        minReplyLines: configured ? value.minReplyLines : null,
        maxReplyLines: configured ? value.maxReplyLines : null,
      }
    },
    adminGuhwoo() {
      const account = loadAccount()
      const ingestHost = account.ingestHost || ''
      const ingestPort = account.ingestPort || 1935
      const streamKey = account.streamKey || ''
      const configured = Boolean(validIngestHost(ingestHost) && streamKey)
      return {
        configured,
        ingestHost,
        ingestPort,
        rtmpUrl: configured ? buildRtmpUrl(ingestHost, streamKey, ingestPort) : null,
      }
    },
    saveGuhwoo(input) {
      const existing = loadAccount()
      const ingestHost = text(input?.ingestHost)
      const ingestPort = input && Object.prototype.hasOwnProperty.call(input, 'ingestPort')
        ? ingestPortValue(input.ingestPort, existing.ingestPort || 1935)
        : (existing.ingestPort || 1935)
      if (!validIngestHost(ingestHost)) throw new Error('ingestHost')
      writeAccount({
        ...existing,
        ingestHost,
        ingestPort,
        streamKey: existing.streamKey || randomBytes(9).toString('hex'),
      })
      return this.adminGuhwoo()
    },
    loadTms() {
      return loadTms()
    },
    adminTms() {
      const value = loadTms()
      return {
        enabled: value.enabled,
        secretId: value.secretId,
        secretKeyMask: maskApiKey(value.secretKey),
        bizType: value.bizType,
        region: value.region,
      }
    },
    saveTms(input) {
      const current = loadTms()
      const next = {
        enabled: input?.enabled === true,
        secretId: text(input?.secretId),
        secretKey: text(input?.secretKey) || current.secretKey,
        bizType: text(input?.bizType),
        region: text(input?.region) || 'ap-guangzhou',
      }
      if (next.enabled) {
        if (!next.secretId) throw new Error('请填写 SecretId')
        if (!next.secretKey) throw new Error('请填写 SecretKey')
        if (!next.bizType) throw new Error('请填写 BizType')
      }
      writeJsonAtomic(tmsFile, next)
      return this.adminTms()
    },
    tmsReady() {
      const value = loadTms()
      return value.enabled === true && Boolean(value.secretId && value.secretKey && value.bizType)
    },
    saveAccountKeys(input) {
      const account = loadAccount()
      if (text(input?.apiKey)) account.apiKey = text(input.apiKey)
      if (text(input?.testApiKey)) account.testApiKey = text(input.testApiKey)
      if (!account.testStreamKey) account.testStreamKey = randomBytes(9).toString('hex')
      writeAccount(account)
      return this.adminAccountKeys()
    },
    adminAccountKeys() {
      const account = loadAccount()
      return { apiKeyMask: maskApiKey(account.apiKey), testApiKeyMask: maskApiKey(account.testApiKey) }
    },
    loadAccount() {
      return loadAccount()
    },
    roleTestConfig(roleId) {
      const account = loadAccount()
      if (!account.testApiKey) throw new Error('请先在基础里保存测试 key')
      const role = persistCharacterFaces(readCatalog()).roles.find((item) => item.id === roleId)
      if (!role) throw new Error('请先保存角色')
      const character = characterOf(role)
      if (!coverUrl(character.image)) throw new Error('请填写形象图片')
      if (!character.description) throw new Error('请填写外貌')
      if (!character.voice) throw new Error('请填写声音')
      if (character.gender !== '男' && character.gender !== '女') throw new Error('请选择性别')
      if ((character.brain || 'hosted') !== 'none' && !character.persona) throw new Error('请填写人设')
      if (!account.testStreamKey) {
        account.testStreamKey = randomBytes(9).toString('hex')
        writeAccount(account)
      }
      const scenes = liveScenesFromFaces(role.faces || [])
      return {
        ...accountBasics(account),
        apiKey: account.testApiKey,
        streamKey: account.testStreamKey,
        ...character,
        openingVoice: text(role.openingVoice),
        scenes: scenes.scenes,
        startImage: '',
        faceRules: {
          autoSwitch: role.autoSwitch !== false,
          autoSwitchCooldown: cooldownValue(role.autoSwitchCooldown),
          voiceSource: role.voiceSource || 'platform',
          faces: role.faces || [],
        },
      }
    },
    listRoles() {
      return presentRoles(persistCharacterFaces(ensureCatalog()))
    },
    createRole() {
      const catalog = persistCharacterFaces(ensureCatalog())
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
        ...structuredClone(source),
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
      dropUnpublishedPlans()
      if (catalog.activeId) syncActiveAccount(catalog)
      return presentRoles(catalog)
    },
    roleDetail(id) {
      const catalog = persistCharacterFaces(ensureCatalog())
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
    faceImage(roleId, faceId) {
      const catalog = ensureCatalog()
      const role = catalog.roles.find((item) => item.id === roleId)
      if (!role) throw new Error('role')
      const face = (Array.isArray(role.faces) ? role.faces : []).find((item) => item.id === faceId)
      if (!face || !text(face.image)) throw Object.assign(new Error('not found'), { status: 404 })
      return face.image
    },
    saveRole(id, input) {
      const catalog = ensureCatalog()
      const index = catalog.roles.findIndex((role) => role.id === id)
      if (index < 0) throw new Error('role')
      const published = input?.published === true
      const active = input?.active === true
      if (active && !published) throw new Error('published')
      const character = applyCharacter(catalog.roles[index], input, published)
      const profile = applyProfile(catalog.roles[index], input, id)
      if (published && profile.gender !== '男' && profile.gender !== '女') throw new Error('请选择性别')
      if (profile.personaLook) {
        character.description = [...profile.personaLook].slice(0, 300).join('')
        character.persona = [...profile.personaLook].slice(0, 500).join('')
      }
      const pictured = ensureCharacterFace({ ...catalog.roles[index], ...character, ...profile }, catalog.roles[index].faces)
      character.image = pictured.image
      profile.faces = pictured.faces
      if (published && !character.image) throw new Error('请填写形象图片')
      const account = loadAccount()
      if (text(input?.apiKey)) account.apiKey = text(input.apiKey)
      if (input && Object.prototype.hasOwnProperty.call(input, 'ingestHost')) {
        account.ingestHost = text(input.ingestHost)
        if (!validIngestHost(account.ingestHost)) throw new Error('ingestHost')
      }
      if (input && Object.prototype.hasOwnProperty.call(input, 'ingestPort')) {
        account.ingestPort = ingestPortValue(input.ingestPort, account.ingestPort || 1935)
      }
      if (input && Object.prototype.hasOwnProperty.call(input, 'extraRtmpUrls')) account.extraRtmpUrls = normalizeRtmpUrls(input.extraRtmpUrls)
      if (!account.streamKey) account.streamKey = randomBytes(9).toString('hex')
      catalog.roles[index] = { ...catalog.roles[index], ...character, ...profile, published }
      if (active) catalog.activeId = id
      else if (catalog.activeId === id) catalog.activeId = null
      writeCatalog(catalog)
      writeAccount(account)
      dropUnpublishedPlans()
      return presentRoles(catalog)
    },
    loadSchedule() {
      const value = { ...emptySchedule, ...readJson(scheduleFile, {}) }
      const startTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.startTime) ? value.startTime : emptySchedule.startTime
      const endTime = /^([01]\d|2[0-3]):([0-5]\d)$/.test(value.endTime) ? value.endTime : emptySchedule.endTime
      const replayUrl = httpsUrl(text(value.replayUrl)) ? text(value.replayUrl) : ''
      const exitUrl = httpUrl(text(value.exitUrl)) ? text(value.exitUrl) : ''
      const slots = readSlots(value.slots)
      const virtualOnline = virtualOnlineCount(value.virtualOnline, false)
      const timezone = validTimeZone(text(value.timezone)) ? text(value.timezone) : emptySchedule.timezone
      const plans = readPublishedPlans(value.plans, ensureCatalog())
      const pausedUntil = Number.isFinite(Date.parse(value.pausedUntil)) ? new Date(value.pausedUntil).toISOString() : null
      const storedTemp = value.tempLive && typeof value.tempLive === 'object' ? value.tempLive : null
      const tempLive = storedTemp?.source === 'tools' ? null : storedTemp
      const skipMarks = Array.isArray(value.skipMarks) ? value.skipMarks.filter((mark) => mark?.planId && mark?.date) : []
      return { enabled: value.enabled === true, startTime, endTime, replayUrl, exitUrl, saveVideo: value.saveVideo === true, recordBurn: value.recordBurn === true, slots, virtualOnline, timezone, plans, pausedUntil, manualHold: value.manualHold === true, tempLive, skipMarks }
    },
    saveSchedule(input) {
      const existing = this.loadSchedule()
      const startTime = text(input?.startTime)
      const endTime = text(input?.endTime)
      const replayUrl = text(input?.replayUrl)
      const exitUrl = input?.exitUrl === undefined ? existing.exitUrl : text(input.exitUrl)
      const slots = normalizeSlots(input?.slots)
      const virtualOnline = virtualOnlineCount(input?.virtualOnline, true)
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(startTime)) throw new Error('开播时间不正确')
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(endTime)) throw new Error('关播时间不正确')
      if (startTime === endTime) throw new Error('开播时间和关播时间不能相同')
      if (replayUrl && !httpsUrl(replayUrl)) throw new Error('回放地址必须是 https')
      if (exitUrl && !httpUrl(exitUrl)) throw new Error('返回地址必须是 http 或 https')
      const timezone = input?.timezone === undefined ? existing.timezone : text(input.timezone)
      if (!validTimeZone(timezone)) throw new Error('时区不正确')
      const catalog = readCatalog()
      const published = catalog.roles.filter((role) => role.published === true)
      const publishedIds = new Set(published.map((role) => role.id))
      const submitted = input?.plans === undefined ? existing.plans : input.plans
      const plans = submitted == null || submitted === ''
        ? []
        : normalizePlans(
          Array.isArray(submitted) ? submitted.filter((item) => publishedIds.has(String(item?.roleId || '').trim())) : submitted,
          {
            names: Object.fromEntries(published.map((role) => [role.id, role.hostName || '未命名'])),
            publishedIds,
          },
        )
      let pausedUntil = existing.pausedUntil
      let manualHold = input?.manualHold === undefined ? existing.manualHold === true : input.manualHold === true
      if (input?.pausedUntil === null) pausedUntil = null
      else if (typeof input?.pausedUntil === 'string') {
        if (!Number.isFinite(Date.parse(input.pausedUntil))) throw new Error('暂停时间不正确')
        pausedUntil = new Date(input.pausedUntil).toISOString()
      }
      let tempLive = input?.tempLive === undefined ? existing.tempLive : input.tempLive
      let skipMarks = input?.skipMarks === undefined ? existing.skipMarks : input.skipMarks
      if (input?.pauseCurrent === true) {
        const current = now()
        const override = activeOverride({ tempLive, timezone }, current)
        if (override) tempLive = { ...override, stopped: true }
        pausedUntil = planWindowEnd(currentPlan({ plans, timezone, skipMarks }, current), current, timezone)?.toISOString() || null
      }
      const value = { enabled: input?.enabled === true, startTime, endTime, replayUrl, exitUrl, saveVideo: input?.saveVideo === true, recordBurn: input?.recordBurn === undefined ? existing.recordBurn === true : input.recordBurn === true, slots, virtualOnline, timezone, plans, pausedUntil, manualHold, tempLive, skipMarks }
      writeJsonAtomic(scheduleFile, value)
      return value
    },
    holdLiveAfterLimit(reason) {
      if (reason !== 'max_duration') return this.loadSchedule()
      return this.saveSchedule({ ...this.loadSchedule(), pauseCurrent: true })
    },
    saveTempLive(input) {
      const existing = this.loadSchedule()
      const source = input?.source === 'role' ? 'role' : ''
      const startAt = text(input?.startAt)
      const endAt = text(input?.endAt)
      const start = parseDateTime(startAt)
      const end = parseDateTime(endAt)
      if (!source || !start || !end) throw new Error('开播时间不正确')
      const zone = existing.timezone
      const parts = zonedParts(now(), zone)
      const currentKey = `${parts.date}T${String(Math.floor(parts.minutes / 60)).padStart(2, '0')}:${String(parts.minutes % 60).padStart(2, '0')}`
      if (startAt < currentKey) throw new Error('开始时间不能早于现在')
      if (endAt <= startAt) throw new Error('结束时间须晚于开始')
      const roleId = text(input?.roleId)
      const role = readCatalog().roles.find((item) => item.id === roleId)
      if (!role || role.published !== true) throw new Error('请选择已发布角色')
      const names = Object.fromEntries(readCatalog().roles.map((role) => [role.id, role.hostName || '未命名']))
      const conflicts = overrideConflicts(existing.plans, startAt, endAt, zone, names)
      if (conflicts.length && input?.confirmConflicts !== true) {
        throw Object.assign(new Error('排期冲突'), { status: 409, conflicts })
      }
      const skipMarks = [...existing.skipMarks]
      for (const conflict of conflicts) {
        if (!skipMarks.some((mark) => mark.planId === conflict.planId && mark.date === conflict.date)) {
          skipMarks.push({ planId: conflict.planId, date: conflict.date })
        }
      }
      const tempLive = { source: 'role', roleId, startAt, endAt, stopped: false }
      return this.saveSchedule({ ...existing, tempLive, skipMarks, manualHold: false, pausedUntil: null })
    },
    liveSource() {
      return 'role'
    },
    liveFaceRules() {
      const catalog = persistCharacterFaces(ensureCatalog())
      const role = catalog.roles.find((item) => item.id === catalog.activeId)
      if (!role) return { autoSwitch: true, autoSwitchCooldown: 2, voiceSource: 'platform', faces: [] }
      return {
        autoSwitch: role.autoSwitch !== false,
        autoSwitchCooldown: cooldownValue(role.autoSwitchCooldown),
        voiceSource: role.voiceSource || 'platform',
        faces: role.faces || [],
      }
    },
    prepareLiveScenes() {
      const catalog = persistCharacterFaces(ensureCatalog())
      const role = catalog.roles.find((item) => item.id === catalog.activeId)
      if (!role) return { scenes: [], startImage: '' }
      if (!coverUrl(role.image)) throw new Error('请填写形象图片')
      const prepared = liveScenesFromFaces(role.faces || [])
      const previous = JSON.stringify(role.faces || [])
      if (previous !== JSON.stringify(prepared.faces)) {
        role.faces = prepared.faces
        writeCatalog(catalog)
      }
      return { scenes: prepared.scenes, startImage: prepared.startImage }
    },
    activeRoleId() {
      return readCatalog().activeId || ''
    },
    activateRole(id) {
      const catalog = readCatalog()
      const role = catalog.roles.find((item) => item.id === id)
      if (!role || role.published !== true) return false
      catalog.activeId = id
      writeCatalog(catalog)
      syncActiveAccount(catalog)
      return true
    },
    beginBroadcast(now = new Date(), meta = {}) {
      if (openBroadcast) return
      openBroadcast = {
        startedAt: now.toISOString(),
        sessionId: text(meta.sessionId),
        hostName: text(meta.hostName),
        roleId: text(meta.roleId),
      }
    },
    finishBroadcast(now = new Date(), stats = {}) {
      if (!openBroadcast) return null
      const seconds = Math.max(0, Math.round((now.getTime() - new Date(openBroadcast.startedAt).getTime()) / 1000))
      const viewers = Number.isInteger(stats.viewers) && stats.viewers > 0 ? stats.viewers : 0
      const chats = Number.isInteger(stats.chats) && stats.chats > 0 ? stats.chats : 0
      const record = {
        startedAt: openBroadcast.startedAt,
        endedAt: now.toISOString(),
        seconds,
        sessionId: openBroadcast.sessionId,
        hostName: openBroadcast.hostName,
        roleId: openBroadcast.roleId,
        viewers,
        chats,
      }
      const records = [record, ...this.broadcastRecords()].slice(0, 20)
      writeJsonAtomic(broadcastFile, records)
      openBroadcast = null
      return record
    },
    openBroadcastState() {
      if (!openBroadcast) return null
      return { ...openBroadcast }
    },
    broadcastRecords() {
      const value = readJson(broadcastFile, [])
      if (!Array.isArray(value)) return []
      return value.filter((item) => item && item.startedAt && item.endedAt).slice(0, 20)
    },
  }
}
