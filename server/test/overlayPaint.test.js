import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { paintOverlayFrame } from '../src/overlayPaint.js'

async function pixels(png) {
  const image = await loadImage(png)
  const canvas = createCanvas(image.width, image.height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(0, 0, image.width, image.height)
}

function darkCount(data, width, x0, y0, x1, y1) {
  let count = 0
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4
      if (data[i + 3] > 80 && data[i] < 80 && data[i + 1] < 80 && data[i + 2] < 90) count += 1
    }
  }
  return count
}

function brightCount(data, width, x0, y0, x1, y1) {
  let count = 0
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4
      if (data[i + 3] > 80 && data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200) count += 1
    }
  }
  return count
}

test('overlay paint draws the reply card, public line and SC chip', async () => {
  const width = 390
  const height = 844
  const png = paintOverlayFrame({
    width,
    height,
    avatarDir: '',
    state: {
      caption: { hostName: '主播', say: '收到', replyTo: { nickname: '小明', text: '加油' } },
      screen: [{ id: 'p', nickname: '小明', text: '加油', from: 'viewer', tier: 'blue', kind: 'chat' }],
      danmaku: [{ id: 'p', nickname: '小明', avatarUrl: '', text: '加油', tier: 'blue', price: 10, seconds: 60, remain: 50000 }],
      fly: null,
    },
  })
  const image = await pixels(png)
  assert.equal(image.width, 390)
  assert.equal(image.height, 844)
  assert.equal(darkCount(image.data, width, 20, 80, 200, 150) > 40, true)
  assert.equal(brightCount(image.data, width, 12, 640, 200, 820) > 10, true)
  assert.equal(darkCount(image.data, width, 12, 560, 200, 630) > 20, true)
})

test('an empty overlay stays transparent', async () => {
  const png = paintOverlayFrame({
    width: 160,
    height: 120,
    avatarDir: '',
    state: { caption: null, screen: [], danmaku: [], fly: null },
  })
  const image = await pixels(png)
  assert.equal(image.data[3], 0)
})
