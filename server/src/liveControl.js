import { randomBytes } from 'node:crypto'

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function points(value) {
  return [...value].length
}

function sceneId(value, { allowCharacter = true } = {}) {
  const id = text(value)
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(id)) throw httpError(400, '场景编号不正确')
  if (!allowCharacter && id === 'character') throw httpError(400, '场景编号不正确')
  return id
}

function secondsOf(value) {
  if (value == null || value === '') return null
  const list = Array.isArray(value) ? value : String(value).includes(',')
    ? String(value).split(',').map((item) => item.trim()).filter(Boolean)
    : [value]
  if (list.length < 1 || list.length > 20) throw httpError(400, '时长不正确')
  return list.map((item) => {
    const number = Number(item)
    if (!Number.isInteger(number) || number < 1 || number > 120) throw httpError(400, '时长不正确')
    return number
  })
}

function httpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

export function buildLiveControl(input) {
  const type = text(input?.type)
  if (type === 'segment') {
    const say = text(input.say)
    const prompt = text(input.prompt)
    if (!say) throw httpError(400, '台词不能为空')
    if (points(say) > 400) throw httpError(400, '台词不能超过 400 字')
    if (points(prompt) > 5000) throw httpError(400, '动作说明不能超过 5000 字')
    const audioUrl = text(input.audioUrl)
    const audioData = text(input.audioData)
    if (audioUrl || audioData) {
      if (audioUrl && !httpsUrl(audioUrl)) throw httpError(400, '音频地址必须是 https')
      if (audioData && !/^data:audio\/(?:wav|mpeg|mp3);base64,/i.test(audioData)) throw httpError(400, '音频格式必须是 wav 或 mp3')
      if (audioData.length > 1_500_000) throw httpError(400, '音频过大')
      return {
        type: 'segment',
        id: text(input.id) || `s-${randomBytes(6).toString('hex')}`,
        say,
        audio: audioUrl ? { url: audioUrl } : { data: audioData },
        policy: text(input.policy) === 'interrupt' ? 'interrupt' : 'append',
      }
    }
    const message = { type: 'segment', id: text(input.id) || `s-${randomBytes(6).toString('hex')}`, say }
    if (prompt) message.prompt = prompt
    const seconds = secondsOf(input.seconds)
    if (seconds) message.seconds = seconds.length === 1 ? seconds[0] : seconds
    const lastFrame = text(input.lastFrame || input.endImage)
    if (lastFrame) message.last_frame = sceneId(lastFrame)
    const policy = text(input.policy) || 'append'
    if (policy !== 'append' && policy !== 'interrupt') throw httpError(400, '不支持的临场操作')
    message.policy = policy
    return message
  }
  if (type === 'image') return { type: 'image', image: sceneId(input.image) }
  if (type === 'image.add') {
    const image = text(input.image)
    const description = text(input.description)
    if (!httpsUrl(image)) throw httpError(400, '场景图片必须是 https 地址')
    if (points(description) < 1 || points(description) > 120) throw httpError(400, '场景说明不能为空且不能超过 120 字')
    return { type: 'image.add', image_id: sceneId(input.imageId, { allowCharacter: false }), image, description }
  }
  if (type === 'cancel') return { type: 'cancel' }
  if (type === 'typing') return { type: 'typing' }
  if (type === 'session.update') {
    const persona = text(input.persona)
    if (!persona || points(persona) > 500) throw httpError(400, '人设不能为空且不能超过 500 字')
    return { type: 'session.update', persona }
  }
  throw httpError(400, '不支持的临场操作')
}
