import { api } from './api.js'

const tokenInput = document.querySelector<HTMLInputElement>('#token')!
const error = document.querySelector<HTMLElement>('#error')!
const funloomForm = document.querySelector<HTMLFormElement>('#funloom')!
const guhwooForm = document.querySelector<HTMLFormElement>('#guhwoo')!
const keyMask = document.querySelector<HTMLElement>('#key-mask')!
const voicePreset = guhwooForm.voicePreset as HTMLSelectElement
const voiceInput = guhwooForm.voice as HTMLInputElement

tokenInput.value = sessionStorage.getItem('live.adminToken') || ''
tokenInput.addEventListener('change', () => {
  sessionStorage.setItem('live.adminToken', tokenInput.value)
  const appId = funloomForm.elements.namedItem('appId')
  if (appId instanceof HTMLInputElement && appId.value.trim()) return
  load().catch(showError)
})

function client() {
  return api('', () => tokenInput.value)
}

function showError(reason: unknown) {
  error.textContent = reason instanceof Error ? reason.message : '保存失败'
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
  error.textContent = ''
  if (!tokenInput.value) return
  const [funloom, guhwoo] = await Promise.all([client().getFunloom(), client().getGuhwoo()])
  fill(funloomForm, {
    appId: funloom.appId || '',
    apiBaseUrl: funloom.apiBaseUrl || '',
    frontendBaseUrl: funloom.frontendBaseUrl || '',
    hostOrigin: funloom.hostOrigin || '',
  })
  fill(guhwooForm, {
    image: guhwoo.image || '',
    description: guhwoo.description || '',
    voice: guhwoo.voice || '',
    persona: guhwoo.persona || '',
    aspectRatio: guhwoo.aspectRatio || 'auto',
  })
  ;(guhwooForm.apiKey as HTMLInputElement).value = ''
  keyMask.textContent = guhwoo.apiKeyMask ? `已保存密钥 ${guhwoo.apiKeyMask}` : '尚未保存密钥'
  await loadVoices()
}

voicePreset.addEventListener('change', () => {
  if (voicePreset.value) voiceInput.value = voicePreset.value
})

funloomForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  sessionStorage.setItem('live.adminToken', tokenInput.value)
  const data = new FormData(funloomForm)
  try {
    await client().saveFunloom({
      appId: String(data.get('appId') || ''),
      apiBaseUrl: String(data.get('apiBaseUrl') || ''),
      frontendBaseUrl: String(data.get('frontendBaseUrl') || ''),
      hostOrigin: String(data.get('hostOrigin') || ''),
    })
    error.textContent = '登录参数已保存'
  } catch (reason) {
    showError(reason)
  }
})

guhwooForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  sessionStorage.setItem('live.adminToken', tokenInput.value)
  const data = new FormData(guhwooForm)
  try {
    const saved = await client().saveGuhwoo({
      apiKey: String(data.get('apiKey') || ''),
      image: String(data.get('image') || ''),
      description: String(data.get('description') || ''),
      voice: String(data.get('voice') || ''),
      persona: String(data.get('persona') || ''),
      aspectRatio: String(data.get('aspectRatio') || 'auto'),
    })
    ;(guhwooForm.apiKey as HTMLInputElement).value = ''
    keyMask.textContent = saved.apiKeyMask ? `已保存密钥 ${saved.apiKeyMask}` : '尚未保存密钥'
    error.textContent = '角色已保存'
  } catch (reason) {
    showError(reason)
  }
})

load().catch(showError)
