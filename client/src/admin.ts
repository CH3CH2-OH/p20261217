import { api } from './api.js'
import { playPlatformStream } from './flvPlayer.js'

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
const panelBasic = document.querySelector<HTMLElement>('#panel-basic')!
const panelFunloom = document.querySelector<HTMLElement>('#panel-funloom')!
const panelGuhwoo = document.querySelector<HTMLElement>('#panel-guhwoo')!
const panels = { basic: panelBasic, funloom: panelFunloom, guhwoo: panelGuhwoo }
const tabs = { basic: tabBasic, funloom: tabFunloom, guhwoo: tabGuhwoo }

function showConfig(name: keyof typeof panels) {
  for (const key of Object.keys(panels) as Array<keyof typeof panels>) {
    panels[key].hidden = key !== name
    tabs[key].setAttribute('aria-selected', String(key === name))
  }
}
tabBasic.addEventListener('click', () => showConfig('basic'))
tabFunloom.addEventListener('click', () => showConfig('funloom'))
tabGuhwoo.addEventListener('click', () => showConfig('guhwoo'))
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
  const [funloom, guhwoo, schedule] = await Promise.all([client().getFunloom(), client().getGuhwoo(), client().getSchedule()])
  fill(basicForm, { startTime: schedule.startTime || '09:00', endTime: schedule.endTime || '22:00' })
  ;(basicForm.elements.namedItem('enabled') as HTMLInputElement).checked = Boolean(schedule.enabled)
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

basicForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  localStorage.setItem('live.adminToken', tokenInput.value)
  const data = new FormData(basicForm)
  try {
    const saved = await client().saveSchedule({
      enabled: (basicForm.elements.namedItem('enabled') as HTMLInputElement).checked,
      startTime: String(data.get('startTime') || ''),
      endTime: String(data.get('endTime') || ''),
    })
    showSchedule(saved)
    showNote('开播时间已保存')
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
