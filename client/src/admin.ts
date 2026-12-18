import { api } from './api.js'
import { playPlatformStream } from './flvPlayer.js'
import { diamondLabel } from './giftCopy.js'

const tokenInput = document.querySelector<HTMLInputElement>('#token')!
const applyToken = document.querySelector<HTMLButtonElement>('#apply-token')!
const error = document.querySelector<HTMLElement>('#error')!
const basicForm = document.querySelector<HTMLFormElement>('#basic')!
const funloomForm = document.querySelector<HTMLFormElement>('#funloom')!
const guhwooForm = document.querySelector<HTMLFormElement>('#guhwoo')!
const scheduleState = document.querySelector<HTMLElement>('#schedule-state')!
const tabBasic = document.querySelector<HTMLButtonElement>('#tab-basic')!
const tabFunloom = document.querySelector<HTMLButtonElement>('#tab-funloom')!
const tabGuhwoo = document.querySelector<HTMLButtonElement>('#tab-guhwoo')!
const tabProducts = document.querySelector<HTMLButtonElement>('#tab-products')!
const panelBasic = document.querySelector<HTMLElement>('#panel-basic')!
const panelFunloom = document.querySelector<HTMLElement>('#panel-funloom')!
const panelGuhwoo = document.querySelector<HTMLElement>('#panel-guhwoo')!
const panelProducts = document.querySelector<HTMLElement>('#panel-products')!
const panels = { basic: panelBasic, funloom: panelFunloom, guhwoo: panelGuhwoo, products: panelProducts }
const tabs = { basic: tabBasic, funloom: tabFunloom, guhwoo: tabGuhwoo, products: tabProducts }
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
  const [funloom, guhwoo, schedule, videos] = await Promise.all([
    client().getFunloom(),
    client().getGuhwoo(),
    client().getSchedule(),
    client().recordings(),
  ])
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

guhwooForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  localStorage.setItem('live.adminToken', tokenInput.value)
  const data = new FormData(guhwooForm)
  try {
    const saved = await client().saveGuhwoo({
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
    })
    ;(guhwooForm.apiKey as HTMLInputElement).value = ''
    keyMask.textContent = saved.apiKeyMask ? `已保存密钥 ${saved.apiKeyMask}` : '尚未保存密钥'
    rtmpUrl.textContent = saved.rtmpUrl ? `Guhwoo 推流地址 ${saved.rtmpUrl}` : '保存后生成推流地址'
    error.textContent = '角色已保存'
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
