import { api } from './api.js'
import { playPlatformStream } from './flvPlayer.js'
import { diamondLabel } from './giftCopy.js'
import { roleStatusText } from './roleStatus.js'

const tokenInput = document.querySelector<HTMLInputElement>('#token')!
const applyToken = document.querySelector<HTMLButtonElement>('#apply-token')!
const error = document.querySelector<HTMLElement>('#error')!
const basicForm = document.querySelector<HTMLFormElement>('#basic')!
const funloomForm = document.querySelector<HTMLFormElement>('#funloom')!
const guhwooForm = document.querySelector<HTMLFormElement>('#guhwoo')!
const scheduleState = document.querySelector<HTMLElement>('#schedule-state')!
const tabRoles = document.querySelector<HTMLButtonElement>('#tab-roles')!
const tabBasic = document.querySelector<HTMLButtonElement>('#tab-basic')!
const tabFunloom = document.querySelector<HTMLButtonElement>('#tab-funloom')!
const tabGuhwoo = document.querySelector<HTMLButtonElement>('#tab-guhwoo')!
const tabProducts = document.querySelector<HTMLButtonElement>('#tab-products')!
const panelRoles = document.querySelector<HTMLElement>('#panel-roles')!
const panelBasic = document.querySelector<HTMLElement>('#panel-basic')!
const panelFunloom = document.querySelector<HTMLElement>('#panel-funloom')!
const panelGuhwoo = document.querySelector<HTMLElement>('#panel-guhwoo')!
const panelProducts = document.querySelector<HTMLElement>('#panel-products')!
const panels = { roles: panelRoles, basic: panelBasic, funloom: panelFunloom, guhwoo: panelGuhwoo, products: panelProducts }
const tabs = { roles: tabRoles, basic: tabBasic, funloom: tabFunloom, guhwoo: tabGuhwoo, products: tabProducts }
const roleCards = document.querySelector<HTMLElement>('#role-cards')!
const rolesEmpty = document.querySelector<HTMLElement>('#roles-empty')!
const roleOverview = document.querySelector<HTMLElement>('#role-overview')!
const roleEditor = document.querySelector<HTMLElement>('#role-editor')!
const newRole = document.querySelector<HTMLButtonElement>('#new-role')!
const backRoles = document.querySelector<HTMLButtonElement>('#back-roles')!
let editingRoleId = ''
let editorActive = false
type RoleReplay = { title: string, seconds: number }
type RoleFace = { name: string, image: string, opening: boolean, targets: string[], condition: string, maxRounds: string }
let editorReplays: RoleReplay[] = []
let editorFaces: RoleFace[] = []
let faceFileIndex = -1
const productRows = document.querySelector<HTMLElement>('#product-rows')!
const productsEmpty = document.querySelector<HTMLElement>('#products-empty')!
const productsError = document.querySelector<HTMLElement>('#products-error')!
const saveProducts = document.querySelector<HTMLButtonElement>('#save-products')!

function showConfig(name: keyof typeof panels) {
  for (const key of Object.keys(panels) as Array<keyof typeof panels>) {
    panels[key].hidden = key !== name
    tabs[key].setAttribute('aria-selected', String(key === name))
  }
}

function renderRoles(roles: { id: string, name: string, image: string, published: boolean, active: boolean }[]) {
  roleCards.replaceChildren()
  rolesEmpty.hidden = roles.length > 0
  for (const role of roles) {
    const card = document.createElement('article')
    card.className = 'role-card'
    const cover = document.createElement('div')
    cover.className = 'role-cover'
    if (role.image) {
      const img = document.createElement('img')
      img.src = role.image
      img.alt = role.name
      cover.append(img)
    } else {
      cover.textContent = '待上传封面'
    }
    const name = document.createElement('h3')
    name.textContent = role.name
    const status = document.createElement('p')
    status.textContent = roleStatusText(role)
    const actions = document.createElement('div')
    actions.className = 'role-actions'
    for (const [action, label] of [['edit', '编辑'], ['copy', '复制'], ['delete', '删除']] as const) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.dataset.action = action
      button.dataset.id = role.id
      button.dataset.name = role.name
      actions.append(button)
    }
    card.append(cover, name, status, actions)
    roleCards.append(card)
  }
}

async function loadRoles() {
  const body = await client().getRoles()
  const roles = body.roles || []
  renderRoles(roles)
  return roles
}
const savedVideos = document.querySelector<HTMLElement>('#saved-videos-list')!
const savedVideosEmpty = document.querySelector<HTMLElement>('#saved-videos-empty')!
let savedVideoKey = ''

function formatSavedVideo(video: { startedAt: string, size: number }) {
  const date = new Date(video.startedAt)
  const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const size = video.size < 1024 * 1024
    ? `${Math.max(1, Math.round(video.size / 1024))} KB`
    : `${(video.size / 1024 / 1024).toFixed(1)} MB`
  return `${date.getMonth() + 1}月${date.getDate()}日 ${clock} · ${size}`
}

function renderSavedVideos(videos: { id: string, startedAt: string, size: number, shown: boolean, title?: string }[]) {
  savedVideoKey = JSON.stringify(videos)
  savedVideos.replaceChildren()
  savedVideosEmpty.hidden = videos.length > 0
  for (const video of videos) {
    const item = document.createElement('li')
    item.className = 'saved-video'
    const label = document.createElement('p')
    label.textContent = formatSavedVideo(video)
    const title = document.createElement('input')
    title.type = 'text'
    title.maxLength = 32
    title.placeholder = '回放标题'
    title.value = video.title || ''
    title.setAttribute('aria-label', '回放标题')
    const actions = document.createElement('div')
    actions.className = 'row'
    const saveTitle = document.createElement('button')
    saveTitle.type = 'button'
    saveTitle.dataset.action = 'title'
    saveTitle.dataset.id = video.id
    saveTitle.textContent = '保存标题'
    const show = document.createElement('button')
    show.type = 'button'
    show.dataset.action = 'show'
    show.dataset.id = video.id
    show.dataset.shown = String(video.shown)
    show.textContent = video.shown ? '取消回放' : '显示在回放区'
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.dataset.action = 'delete'
    remove.dataset.id = video.id
    remove.textContent = '删除'
    actions.append(saveTitle, show, remove)
    item.append(label, title, actions)
    savedVideos.append(item)
  }
}

savedVideos.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.id || !button.dataset.action) return
  try {
    if (button.dataset.action === 'delete' && !window.confirm('删除这个录像？')) return
    const titleInput = button.closest('li')?.querySelector('input')
    const body = button.dataset.action === 'delete'
      ? await client().deleteRecording(button.dataset.id)
      : button.dataset.action === 'title'
        ? await client().setRecordingTitle(button.dataset.id, titleInput?.value || '')
        : await client().showRecording(button.dataset.id, button.dataset.shown !== 'true')
    renderSavedVideos(body.recordings || [])
    showNote(button.dataset.action === 'delete' ? '录像已删除' : '回放设置已保存')
  } catch (reason) {
    showError(reason)
  }
})

async function refreshSavedVideos() {
  if (!tokenInput.value) return
  const body = await client().recordings()
  const videos = body.recordings || []
  const key = JSON.stringify(videos)
  if (key === savedVideoKey) return
  renderSavedVideos(videos)
}

tabRoles.addEventListener('click', () => {
  showConfig('roles')
  showRoleOverview()
  loadRoles().catch((reason) => showError(reason))
})
tabBasic.addEventListener('click', () => {
  showConfig('basic')
  refreshSavedVideos().catch(() => {})
})
tabFunloom.addEventListener('click', () => showConfig('funloom'))
tabGuhwoo.addEventListener('click', () => showConfig('guhwoo'))
tabProducts.addEventListener('click', () => {
  showConfig('products')
  loadProducts().catch((reason) => { productsError.textContent = reason instanceof Error ? reason.message : '弹幕暂时无法加载' })
})

async function loadProducts() {
  productsError.textContent = ''
  const body = await client().getProducts()
  const items = body.items || []
  productRows.replaceChildren()
  productsEmpty.hidden = items.length > 0
  for (const item of items) {
    const row = document.createElement('tr')
    const shelf = document.createElement('input')
    shelf.type = 'checkbox'
    shelf.checked = item.enabled === true
    shelf.dataset.role = 'enabled'
    const seconds = document.createElement('input')
    seconds.type = 'number'
    seconds.min = '0'
    seconds.max = '86400'
    seconds.step = '1'
    seconds.value = String(Number.isInteger(item.seconds) ? item.seconds : 0)
    seconds.dataset.role = 'seconds'
    row.dataset.itemId = item.itemId
    const cells = [shelf, item.name, diamondLabel(item.exchangePrice), seconds]
    for (const cell of cells) {
      const td = document.createElement('td')
      if (typeof cell === 'string') td.textContent = cell
      else td.append(cell)
      row.append(td)
    }
    productRows.append(row)
  }
}

saveProducts.addEventListener('click', async () => {
  productsError.textContent = ''
  const items = Array.from(productRows.querySelectorAll('tr')).map((row) => ({
    itemId: row.dataset.itemId,
    enabled: (row.querySelector('[data-role="enabled"]') as HTMLInputElement).checked,
    seconds: Number((row.querySelector('[data-role="seconds"]') as HTMLInputElement).value),
  }))
  try {
    await client().saveProducts({ items })
    showNote('弹幕已保存')
    await loadProducts()
  } catch (reason) {
    productsError.textContent = reason instanceof Error ? reason.message : '弹幕暂时无法加载'
  }
})
const secretMask = document.querySelector<HTMLElement>('#secret-mask')!
const keyMask = document.querySelector<HTMLElement>('#key-mask')!
const rtmpUrl = document.querySelector<HTMLElement>('#rtmp-url')!
const liveStatus = document.querySelector<HTMLElement>('#live-status')!
const start = document.querySelector<HTMLButtonElement>('#start')!
const stop = document.querySelector<HTMLButtonElement>('#stop')!
const controls = document.querySelector<HTMLFormElement>('#controls')!
const controlFields = document.querySelector<HTMLFieldSetElement>('#control-fields')!
const preview = document.querySelector<HTMLVideoElement>('#preview')!
const previewUnmute = document.querySelector<HTMLButtonElement>('#preview-unmute')!
const liveDetail = document.querySelector<HTMLElement>('#live-detail')!
let stopPreview: (() => void) | null = null
const voicePreset = guhwooForm.voicePreset as HTMLSelectElement
const voiceInput = guhwooForm.voice as HTMLInputElement

tokenInput.value = localStorage.getItem('live.adminToken') || ''

async function applyAdminToken() {
  tokenInput.value = tokenInput.value.trim()
  localStorage.setItem('live.adminToken', tokenInput.value)
  await load()
  if (!error.textContent) showNote('配置已载入')
}

applyToken.addEventListener('click', () => {
  applyAdminToken().catch(showError)
})
tokenInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return
  event.preventDefault()
  applyAdminToken().catch(showError)
})

function client() {
  return api('', () => tokenInput.value)
}

function sceneLines(value: string) {
  return value.split(/\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [id, image, ...rest] = line.split(/\s+/)
    return { id, image, description: rest.join(' ') }
  })
}

function showError(reason: unknown) {
  error.classList.remove('ok')
  error.textContent = reason instanceof Error ? reason.message : '保存失败'
}

function showNote(message: string) {
  error.classList.add('ok')
  error.textContent = message
}

function showSchedule(schedule: { enabled?: boolean, active?: boolean, lastError?: string | null }) {
  const state = schedule.enabled
    ? (schedule.active ? '当前处于开播时段' : '当前不在开播时段')
    : '自动开关播未开启'
  scheduleState.textContent = schedule.lastError ? `${state}。上次自动操作失败：${schedule.lastError}` : state
}

function fill(form: HTMLFormElement, values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) {
    const field = form.elements.namedItem(key)
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
      field.value = value
    }
  }
}

async function loadVoices() {
  voicePreset.innerHTML = '<option value="">手写声音</option>'
  try {
    const body = await client().voices()
    for (const voice of body.voices || []) {
      const option = document.createElement('option')
      option.value = voice.id
      option.textContent = voice.name
      voicePreset.append(option)
    }
  } catch {
    voicePreset.innerHTML = '<option value="">手写声音</option>'
  }
}

async function load() {
  error.classList.remove('ok')
  error.textContent = ''
  if (!tokenInput.value) {
    error.textContent = '请先填写管理口令，再点确定'
    return
  }
  const [funloom, guhwoo, schedule, videos, roles] = await Promise.all([
    client().getFunloom(),
    client().getGuhwoo(),
    client().getSchedule(),
    client().recordings(),
    client().getRoles(),
  ])
  renderRoles(roles.roles || [])
  const activeRole = (roles.roles || []).find((role: { active?: boolean }) => role.active)
  editingRoleId = activeRole?.id || ''
  ;(guhwooForm.elements.namedItem('published') as HTMLInputElement).checked = Boolean(activeRole?.published)
  ;(guhwooForm.elements.namedItem('active') as HTMLInputElement).checked = Boolean(activeRole?.active)
  renderSavedVideos(videos.recordings || [])
  fill(basicForm, {
    startTime: schedule.startTime || '09:00',
    endTime: schedule.endTime || '22:00',
    replayUrl: schedule.replayUrl || '',
    virtualOnline: String(schedule.virtualOnline || 0),
  })
  ;(basicForm.elements.namedItem('enabled') as HTMLInputElement).checked = Boolean(schedule.enabled)
  ;(basicForm.elements.namedItem('saveVideo') as HTMLInputElement).checked = Boolean(schedule.saveVideo)
  renderScheduleRows(schedule.slots || [])
  showSchedule(schedule)
  fill(funloomForm, {
    appId: funloom.appId || '',
    apiBaseUrl: funloom.apiBaseUrl || '',
    frontendBaseUrl: funloom.frontendBaseUrl || '',
    hostOrigin: funloom.hostOrigin || '',
  })
  ;(funloomForm.appSecret as HTMLInputElement).value = ''
  secretMask.textContent = funloom.appSecretMask ? `已保存应用密钥 ${funloom.appSecretMask}` : '尚未保存应用密钥'
  fill(guhwooForm, {
    hostName: guhwoo.hostName || '',
    image: guhwoo.image || '',
    description: guhwoo.description || '',
    voice: guhwoo.voice || '',
    voiceSource: guhwoo.voiceSource || 'platform',
    persona: guhwoo.persona || '',
    brain: guhwoo.brain || 'hosted',
    language: guhwoo.language || 'zh',
    aspectRatio: guhwoo.aspectRatio || 'auto',
    ingestHost: guhwoo.ingestHost || '',
    maxDurationSeconds: guhwoo.maxDurationSeconds ? String(guhwoo.maxDurationSeconds) : '',
    idleTimeoutSeconds: guhwoo.idleTimeoutSeconds ? String(guhwoo.idleTimeoutSeconds) : '',
    idlePrompt: idleField(guhwoo),
    startImage: guhwoo.startImage || '',
    scenes: (guhwoo.scenes || []).map((scene: { id: string, image: string, description: string }) => `${scene.id} ${scene.image} ${scene.description}`).join('\n'),
    extraRtmpUrls: (guhwoo.extraRtmpUrls || []).join('\n'),
  })
  ;(guhwooForm.apiKey as HTMLInputElement).value = ''
  keyMask.textContent = guhwoo.apiKeyMask ? `已保存密钥 ${guhwoo.apiKeyMask}` : '尚未保存密钥'
  rtmpUrl.textContent = guhwoo.rtmpUrl ? `Guhwoo 推流地址 ${guhwoo.rtmpUrl}` : '保存后生成推流地址。主机必须是公网地址，Guhwoo 不会推到本机回环地址。'
  await loadVoices()
}

voicePreset.addEventListener('change', () => {
  if (voicePreset.value) voiceInput.value = voicePreset.value
})

const scheduleRows = document.querySelector<HTMLTableSectionElement>('#schedule-rows')!
const scheduleEmpty = document.querySelector<HTMLElement>('#schedule-empty')!

function renderScheduleRows(slots: { date: string, startTime: string, endTime: string }[]) {
  scheduleRows.replaceChildren()
  for (const slot of slots) addSlotRow(slot)
  scheduleEmpty.hidden = slots.length > 0
}

function addSlotRow(slot: { date?: string, startTime?: string, endTime?: string } = {}) {
  const row = document.createElement('tr')
  const date = document.createElement('input')
  date.type = 'date'
  date.dataset.field = 'date'
  date.required = true
  date.value = slot.date || ''
  const start = document.createElement('input')
  start.type = 'time'
  start.dataset.field = 'start'
  start.required = true
  start.value = slot.startTime || (basicForm.elements.namedItem('startTime') as HTMLInputElement).value || '09:00'
  const end = document.createElement('input')
  end.type = 'time'
  end.dataset.field = 'end'
  end.required = true
  end.value = slot.endTime || (basicForm.elements.namedItem('endTime') as HTMLInputElement).value || '22:00'
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.textContent = '删除'
  remove.addEventListener('click', () => {
    row.remove()
    scheduleEmpty.hidden = scheduleRows.rows.length > 0
  })
  for (const field of [date, start, end, remove]) {
    const cell = document.createElement('td')
    cell.append(field)
    row.append(cell)
  }
  scheduleRows.append(row)
  scheduleEmpty.hidden = true
}

function collectSlots() {
  return [...scheduleRows.rows].map((row) => ({
    date: (row.querySelector('[data-field="date"]') as HTMLInputElement).value,
    startTime: (row.querySelector('[data-field="start"]') as HTMLInputElement).value,
    endTime: (row.querySelector('[data-field="end"]') as HTMLInputElement).value,
  }))
}

document.querySelector<HTMLButtonElement>('#add-slot')!.addEventListener('click', () => addSlotRow())

basicForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  localStorage.setItem('live.adminToken', tokenInput.value)
  const data = new FormData(basicForm)
  try {
    const saved = await client().saveSchedule({
      enabled: (basicForm.elements.namedItem('enabled') as HTMLInputElement).checked,
      startTime: String(data.get('startTime') || ''),
      endTime: String(data.get('endTime') || ''),
      replayUrl: String(data.get('replayUrl') || ''),
      saveVideo: (basicForm.elements.namedItem('saveVideo') as HTMLInputElement).checked,
      slots: collectSlots(),
      virtualOnline: Number(data.get('virtualOnline') || 0),
    })
    renderScheduleRows(saved.slots || [])
    showSchedule(saved)
    showNote('基础设置已保存')
  } catch (reason) {
    showError(reason)
  }
})

funloomForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  localStorage.setItem('live.adminToken', tokenInput.value)
  const data = new FormData(funloomForm)
  try {
    const saved = await client().saveFunloom({
      appId: String(data.get('appId') || ''),
      appSecret: String(data.get('appSecret') || ''),
      apiBaseUrl: String(data.get('apiBaseUrl') || ''),
      frontendBaseUrl: String(data.get('frontendBaseUrl') || ''),
      hostOrigin: String(data.get('hostOrigin') || ''),
    })
    ;(funloomForm.appSecret as HTMLInputElement).value = ''
    secretMask.textContent = saved.appSecretMask ? `已保存应用密钥 ${saved.appSecretMask}` : '尚未保存应用密钥'
    error.textContent = '登录参数已保存'
  } catch (reason) {
    showError(reason)
  }
})

function rolePayload(data: FormData) {
  return {
    apiKey: String(data.get('apiKey') || ''),
    hostName: String(data.get('hostName') || ''),
    image: String(data.get('image') || ''),
    description: String(data.get('description') || ''),
    voice: String(data.get('voice') || ''),
    voiceSource: String(data.get('voiceSource') || 'platform'),
    persona: String(data.get('persona') || ''),
    brain: String(data.get('brain') || 'hosted'),
    language: String(data.get('language') || 'zh'),
    aspectRatio: String(data.get('aspectRatio') || 'auto'),
    ingestHost: String(data.get('ingestHost') || ''),
    maxDurationSeconds: String(data.get('maxDurationSeconds') || ''),
    idleTimeoutSeconds: String(data.get('idleTimeoutSeconds') || ''),
    idlePrompt: String(data.get('idlePrompt') || ''),
    startImage: String(data.get('startImage') || ''),
    scenes: sceneLines(String(data.get('scenes') || '')),
    extraRtmpUrls: String(data.get('extraRtmpUrls') || '').split(/\n/).map((line) => line.trim()).filter(Boolean),
    published: (guhwooForm.elements.namedItem('published') as HTMLInputElement).checked,
    active: (guhwooForm.elements.namedItem('active') as HTMLInputElement).checked,
  }
}

function showRoleAccount(saved: { apiKeyMask?: string | null, rtmpUrl?: string | null }) {
  ;(guhwooForm.apiKey as HTMLInputElement).value = ''
  keyMask.textContent = saved.apiKeyMask ? `已保存密钥 ${saved.apiKeyMask}` : '尚未保存密钥'
  rtmpUrl.textContent = saved.rtmpUrl ? `Guhwoo 推流地址 ${saved.rtmpUrl}` : '保存后生成推流地址'
}

function showRoleOverview() {
  roleOverview.hidden = false
  roleEditor.hidden = true
}

function showRoleEditor() {
  showConfig('roles')
  roleOverview.hidden = true
  roleEditor.hidden = false
}

function clock(seconds: number) {
  const safe = Number.isInteger(seconds) && seconds > 0 ? seconds : 0
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`
}

function roleNameInput() { return document.querySelector<HTMLInputElement>('#role-name')! }
function roleGenderInput() { return document.querySelector<HTMLSelectElement>('#role-gender')! }
function roleTitleInput() { return document.querySelector<HTMLInputElement>('#role-room-title')! }
function roleImageInput() { return document.querySelector<HTMLInputElement>('#role-image')! }
function roleLookInput() { return document.querySelector<HTMLTextAreaElement>('#role-look')! }
function roleOpeningInput() { return document.querySelector<HTMLTextAreaElement>('#role-opening')! }
function roleBoundaryInput() { return document.querySelector<HTMLTextAreaElement>('#role-boundary')! }

function paintPhone() {
  const title = roleTitleInput().value.trim() || roleNameInput().value.trim() || '直播间'
  document.querySelector<HTMLElement>('#role-phone-title')!.textContent = title
  const stage = document.querySelector<HTMLElement>('#role-phone-stage')!
  const image = roleImageInput().value.trim()
  stage.classList.toggle('has-image', Boolean(image))
  stage.style.backgroundImage = image ? `url("${image.replace(/"/g, '')}")` : ''
  stage.textContent = image ? '' : '待上传封面'
}

function renderReplays() {
  const list = document.querySelector<HTMLElement>('#role-replays')!
  const empty = document.querySelector<HTMLElement>('#role-replay-empty')!
  list.replaceChildren()
  empty.hidden = editorReplays.length > 0
  editorReplays.forEach((replay, index) => {
    const card = document.createElement('article')
    card.className = 'replay-card'
    const thumb = document.createElement('div')
    thumb.className = 'replay-thumb'
    thumb.textContent = '▶'
    const title = document.createElement('strong')
    title.textContent = replay.title
    const time = document.createElement('span')
    time.textContent = clock(replay.seconds)
    const actions = document.createElement('div')
    actions.className = 'role-mini'
    for (const [action, label] of [['replace-replay', '替换'], ['delete-replay', '删除']] as const) {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label
      button.dataset.action = action
      button.dataset.index = String(index)
      actions.append(button)
    }
    card.append(thumb, title, time, actions)
    list.append(card)
  })
}

function renderFaces() {
  const list = document.querySelector<HTMLElement>('#role-faces')!
  list.replaceChildren()
  editorFaces.forEach((face, index) => {
    const card = document.createElement('article')
    card.className = 'face-card'
    const thumb = document.createElement('div')
    thumb.className = 'face-thumb'
    thumb.textContent = `第${['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][index] || index + 1}张`
    if (face.image) {
      thumb.style.backgroundImage = `url("${face.image.replace(/"/g, '')}")`
      thumb.textContent = ''
    }
    const body = document.createElement('div')
    const top = document.createElement('div')
    top.className = 'face-top'
    const opening = document.createElement('label')
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'role-opening-face'
    radio.checked = face.opening
    radio.addEventListener('change', () => {
      editorFaces = editorFaces.map((item, itemIndex) => ({ ...item, opening: itemIndex === index }))
      renderFaces()
      paintPhone()
    })
    opening.append(radio, document.createTextNode(' 开场'))
    const name = document.createElement('input')
    name.className = 'face-name'
    name.maxLength = 16
    name.value = face.name
    name.placeholder = '差分名称'
    name.addEventListener('input', () => { editorFaces[index].name = name.value })
    name.addEventListener('blur', () => renderFaces())
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'linkish'
    remove.textContent = '删除'
    remove.addEventListener('click', () => {
      editorFaces.splice(index, 1)
      renderFaces()
      paintPhone()
    })
    top.append(opening, name, remove)
    const jump = document.createElement('p')
    jump.className = 'role-help'
    jump.textContent = '从这张脸直接播到'
    const chips = document.createElement('div')
    chips.className = 'face-chips'
    editorFaces.forEach((other, otherIndex) => {
      if (otherIndex === index || !other.name.trim()) return
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.textContent = other.name.trim()
      chip.setAttribute('aria-pressed', String(face.targets.includes(other.name.trim())))
      chip.addEventListener('click', () => {
        const target = other.name.trim()
        const has = editorFaces[index].targets.includes(target)
        editorFaces[index].targets = has ? editorFaces[index].targets.filter((item) => item !== target) : [...editorFaces[index].targets, target]
        renderFaces()
      })
      chips.append(chip)
    })
    const condition = document.createElement('input')
    condition.value = face.condition
    condition.placeholder = '留空时仅手动切换'
    condition.addEventListener('input', () => { editorFaces[index].condition = condition.value })
    const roundsLabel = document.createElement('label')
    roundsLabel.textContent = '自动切换后最多停留几轮'
    const rounds = document.createElement('select')
    for (const option of ['不限', '1', '2', '3']) {
      const item = document.createElement('option')
      item.value = option
      item.textContent = option
      rounds.append(item)
    }
    rounds.value = ['不限', '1', '2', '3'].includes(face.maxRounds) ? face.maxRounds : '不限'
    rounds.addEventListener('change', () => { editorFaces[index].maxRounds = rounds.value })
    const changeImage = document.createElement('button')
    changeImage.type = 'button'
    changeImage.className = 'linkish'
    changeImage.textContent = face.image ? '更换图片' : '上传图片'
    changeImage.addEventListener('click', () => {
      faceFileIndex = index
      document.querySelector<HTMLInputElement>('#role-face-file')!.click()
    })
    roundsLabel.append(rounds)
    body.append(top, jump, chips, condition, roundsLabel, changeImage)
    card.append(thumb, body)
    list.append(card)
  })
}

function readVideoSeconds(file: File) {
  return new Promise<number>((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      const seconds = Math.round(video.duration)
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(seconds) ? Math.min(seconds, 86400) : 0)
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(0)
    }
    video.src = url
  })
}

function readFaceImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    if (file.size > 1500000) {
      reject(new Error('图片需小于 1.5MB'))
      return
    }
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

async function openRole(id: string) {
  const role = await client().getRole(id)
  editingRoleId = role.id
  editorActive = role.active === true
  editorReplays = (role.replays || []).map((item: RoleReplay) => ({ title: item.title, seconds: item.seconds }))
  editorFaces = (role.faces || []).map((item: RoleFace) => ({
    name: item.name,
    image: item.image || '',
    opening: item.opening === true,
    targets: item.targets || [],
    condition: item.condition || '',
    maxRounds: item.maxRounds || '不限',
  }))
  roleNameInput().value = role.hostName || ''
  roleGenderInput().value = role.gender === '男' || role.gender === '女' ? role.gender : ''
  roleTitleInput().value = role.roomTitle || ''
  roleImageInput().value = role.image || ''
  roleLookInput().value = role.personaLook || role.persona || role.description || ''
  roleOpeningInput().value = role.openingVoice || ''
  roleBoundaryInput().value = role.boundary || ''
  ;(document.querySelector<HTMLInputElement>('#role-auto-switch')!).checked = role.autoSwitch !== false
  renderReplays()
  renderFaces()
  paintPhone()
  document.querySelector<HTMLButtonElement>('#role-tab-edit')!.setAttribute('aria-selected', 'true')
  document.querySelector<HTMLButtonElement>('#role-tab-test')!.setAttribute('aria-selected', 'false')
  document.querySelector<HTMLElement>('#role-edit-pane')!.hidden = false
  document.querySelector<HTMLElement>('#role-test-pane')!.hidden = true
  showRoleEditor()
}

async function saveRoleCard(published: boolean) {
  if (!editingRoleId) return
  await client().saveRole(editingRoleId, {
    hostName: roleNameInput().value.trim() || '新角色',
    image: roleImageInput().value.trim(),
    gender: roleGenderInput().value,
    roomTitle: roleTitleInput().value.trim(),
    personaLook: roleLookInput().value.trim(),
    openingVoice: roleOpeningInput().value.trim(),
    boundary: roleBoundaryInput().value.trim(),
    autoSwitch: document.querySelector<HTMLInputElement>('#role-auto-switch')!.checked,
    replays: editorReplays,
    faces: editorFaces.map((face) => ({ ...face, name: face.name.trim() || '差分' })),
    published,
    active: published && editorActive,
  })
  editorActive = published && editorActive
  showNote(published ? '角色卡已发布' : '草稿已保存')
  paintPhone()
}

guhwooForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  localStorage.setItem('live.adminToken', tokenInput.value)
  const data = new FormData(guhwooForm)
  try {
    const payload = rolePayload(data)
    if (editingRoleId) {
      await client().saveRole(editingRoleId, payload)
      showRoleAccount(await client().getRole(editingRoleId))
    } else {
      showRoleAccount(await client().saveGuhwoo(payload))
    }
    const roles = await loadRoles()
    if (!editingRoleId) {
      const activeRole = roles.find((role: { id: string, active: boolean }) => role.active)
      editingRoleId = activeRole?.id || ''
    }
    error.textContent = '角色已保存'
  } catch (reason) {
    showError(reason)
  }
})

for (const id of ['role-name', 'role-room-title', 'role-image']) {
  document.querySelector(id.startsWith('role') ? `#${id}` : id)?.addEventListener('input', paintPhone)
}
document.querySelector('#role-tab-edit')!.addEventListener('click', () => {
  document.querySelector('#role-tab-edit')!.setAttribute('aria-selected', 'true')
  document.querySelector('#role-tab-test')!.setAttribute('aria-selected', 'false')
  document.querySelector<HTMLElement>('#role-edit-pane')!.hidden = false
  document.querySelector<HTMLElement>('#role-test-pane')!.hidden = true
})
document.querySelector('#role-tab-test')!.addEventListener('click', () => {
  document.querySelector('#role-tab-edit')!.setAttribute('aria-selected', 'false')
  document.querySelector('#role-tab-test')!.setAttribute('aria-selected', 'true')
  document.querySelector<HTMLElement>('#role-edit-pane')!.hidden = true
  document.querySelector<HTMLElement>('#role-test-pane')!.hidden = false
})
document.querySelector('#role-test-toggle')!.addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement
  const running = button.textContent === '停止测试'
  button.textContent = running ? '开始测试' : '停止测试'
  showNote(running ? '测试已停止' : '测试画面在左侧预览')
})
document.querySelector('#role-add-replay')!.addEventListener('click', () => {
  faceFileIndex = -1
  const input = document.querySelector<HTMLInputElement>('#role-replay-file')!
  input.value = ''
  input.click()
})
document.querySelector('#role-replays')!.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.action) return
  const index = Number(button.dataset.index)
  if (button.dataset.action === 'delete-replay') {
    editorReplays.splice(index, 1)
    renderReplays()
    return
  }
  faceFileIndex = index
  const input = document.querySelector<HTMLInputElement>('#role-replay-file')!
  input.value = ''
  input.click()
})
document.querySelector('#role-replay-file')!.addEventListener('change', async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    const seconds = await readVideoSeconds(file)
    const title = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || '回放'
    if (faceFileIndex >= 0) editorReplays[faceFileIndex] = { title, seconds }
    else editorReplays.push({ title, seconds })
    faceFileIndex = -1
    renderReplays()
  } catch (reason) {
    showError(reason)
  }
})
document.querySelector('#role-add-face')!.addEventListener('click', () => {
  editorFaces.push({ name: `差分${editorFaces.length + 1}`, image: '', opening: editorFaces.length === 0, targets: [], condition: '', maxRounds: '不限' })
  renderFaces()
  paintPhone()
})
document.querySelector('#role-face-file')!.addEventListener('change', async (event) => {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file || faceFileIndex < 0) return
  try {
    editorFaces[faceFileIndex].image = await readFaceImage(file)
    renderFaces()
    paintPhone()
  } catch (reason) {
    showError(reason)
  }
})
document.querySelector('#role-save-draft')!.addEventListener('click', () => {
  saveRoleCard(false).catch(showError)
})
document.querySelector('#role-publish')!.addEventListener('click', () => {
  saveRoleCard(true).catch(showError)
})

newRole.addEventListener('click', async () => {
  try {
    const body = await client().createRole()
    const created = (body.roles || [])[body.roles.length - 1]
    renderRoles(body.roles || [])
    if (created) await openRole(created.id)
  } catch (reason) {
    showError(reason)
  }
})

backRoles.addEventListener('click', () => {
  showConfig('roles')
  loadRoles().catch((reason) => showError(reason))
})

roleCards.addEventListener('click', async (event) => {
  const button = (event.target as HTMLElement).closest('button')
  if (!button?.dataset.id || !button.dataset.action) return
  try {
    if (button.dataset.action === 'edit') {
      await openRole(button.dataset.id)
      return
    }
    if (button.dataset.action === 'copy') {
      renderRoles((await client().copyRole(button.dataset.id)).roles || [])
      showNote('角色已复制')
      return
    }
    if (!window.confirm(`删除角色「${button.dataset.name || ''}」？`)) return
    renderRoles((await client().deleteRole(button.dataset.id)).roles || [])
    if (editingRoleId === button.dataset.id) editingRoleId = ''
    showNote('角色已删除')
  } catch (reason) {
    showError(reason)
  }
})

function idleField(guhwoo: { idlePrompt?: string, idleActions?: { prompt: string, weight: number }[] }) {
  if (guhwoo.idleActions?.length) {
    return guhwoo.idleActions.map((item) => item.weight === 1 ? item.prompt : `${item.prompt} | ${item.weight}`).join('\n')
  }
  return guhwoo.idlePrompt || ''
}

async function refreshLive() {
  const state = tokenInput.value
    ? await client().liveAdmin().catch(() => fetch('/api/live').then((response) => response.json()))
    : await fetch('/api/live').then((response) => response.json())
  const labels: Record<string, string> = { idle: '未开播', starting: '正在开播', live: '直播中', closing: '正在结束' }
  liveStatus.textContent = labels[state.status] || state.status
  start.disabled = state.status !== 'idle'
  stop.disabled = state.status === 'idle'
  controlFields.disabled = state.status !== 'live'
  const lines = []
  if (state.billedSeconds != null) lines.push(`已计费 ${state.billedSeconds} 秒`)
  if (state.image) lines.push(`当前画面 ${state.image}`)
  if (state.warning) lines.push(state.warning)
  for (const item of state.rtmp || []) lines.push(`推流 ${item.host || ''} ${item.state || ''}${item.error ? ` ${item.error}` : ''}`)
  liveDetail.textContent = lines.join(' · ')
  if (state.status === 'live' && state.playbackUrl) {
    if (preview.dataset.url !== state.playbackUrl) {
      stopPreview?.()
      preview.hidden = false
      previewUnmute.hidden = false
      preview.dataset.url = state.playbackUrl
      const playback = playPlatformStream(preview, state.playbackUrl)
      stopPreview = () => playback.stop()
      if (!playback.supported) liveDetail.textContent = [liveDetail.textContent, '当前浏览器不能播放平台转发的直播流'].filter(Boolean).join(' · ')
    }
  } else if (preview.dataset.url) {
    stopPreview?.()
    stopPreview = null
    preview.hidden = true
    previewUnmute.hidden = true
    preview.muted = true
    delete preview.dataset.url
  }
  await refreshSavedVideos().catch(() => {})
}

previewUnmute.addEventListener('click', () => {
  preview.muted = false
  previewUnmute.hidden = true
  preview.play().catch(() => {})
})

start.addEventListener('click', async () => {
  localStorage.setItem('live.adminToken', tokenInput.value)
  try {
    await client().startLive()
    error.textContent = ''
    await refreshLive()
  } catch (reason) {
    showError(reason)
  }
})

stop.addEventListener('click', async () => {
  localStorage.setItem('live.adminToken', tokenInput.value)
  try {
    await client().stopLive()
    error.textContent = ''
    await refreshLive()
    window.setTimeout(() => { refreshSavedVideos().catch(() => {}) }, 1500)
  } catch (reason) {
    showError(reason)
  }
})

async function sendControl(value: Record<string, unknown>) {
  localStorage.setItem('live.adminToken', tokenInput.value)
  try {
    await client().controlLive(value)
    error.textContent = '临场操作已发送'
  } catch (reason) {
    showError(reason)
  }
}

controls.addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = new FormData(controls)
  const seconds = String(data.get('seconds') || '').trim()
  const file = (controls.elements.namedItem('audioFile') as HTMLInputElement).files?.[0]
  if (file && file.size > 1_000_000) {
    error.textContent = '音频过大'
    return
  }
  const audioData = file ? await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  }) : ''
  sendControl({
    type: 'segment',
    say: String(data.get('say') || ''),
    prompt: String(data.get('prompt') || ''),
    seconds: seconds.includes(',') ? seconds : (seconds ? Number(seconds) : ''),
    endImage: String(data.get('endImage') || ''),
    policy: String(data.get('policy') || 'append'),
    audioUrl: String(data.get('audioUrl') || ''),
    audioData,
  })
})

document.querySelector<HTMLButtonElement>('#cut-image')!.addEventListener('click', () => {
  sendControl({ type: 'image', image: String(new FormData(controls).get('image') || '') })
})

document.querySelector<HTMLButtonElement>('#add-image')!.addEventListener('click', () => {
  const data = new FormData(controls)
  sendControl({
    type: 'image.add',
    imageId: String(data.get('imageId') || ''),
    image: String(data.get('sceneImage') || ''),
    description: String(data.get('sceneDescription') || ''),
  })
})

document.querySelector<HTMLButtonElement>('#update-persona')!.addEventListener('click', () => {
  sendControl({ type: 'session.update', persona: String(new FormData(controls).get('nextPersona') || '') })
})

document.querySelector<HTMLButtonElement>('#cancel-live')!.addEventListener('click', () => {
  sendControl({ type: 'cancel' })
})

document.querySelector<HTMLButtonElement>('#typing')!.addEventListener('click', () => {
  sendControl({ type: 'typing' })
})

load().then(refreshLive).catch(showError)
setInterval(() => { refreshLive().catch(() => {}) }, 3000)
