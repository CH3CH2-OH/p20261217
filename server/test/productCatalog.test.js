import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeCatalog, normalizeChoices, publicCatalog } from '../src/productCatalog.js'

const platform = [
  { itemId: 'rose', name: '玫瑰', exchangePrice: 10 },
  { itemId: 'beer', name: '啤酒', exchangePrice: 20 },
]

test('merge keeps platform order, name, and price', () => {
  const merged = mergeCatalog(platform, [
    { itemId: 'beer', emoji: '🍺', enabled: true },
    { itemId: 'gone', emoji: '🚀', enabled: true },
  ])
  assert.deepEqual(merged, [
    { itemId: 'rose', name: '玫瑰', exchangePrice: 10, emoji: '', seconds: 0, enabled: false },
    { itemId: 'beer', name: '啤酒', exchangePrice: 20, emoji: '🍺', seconds: 0, enabled: true },
  ])
})

test('public catalog returns only enabled items', () => {
  const merged = mergeCatalog(platform, [{ itemId: 'rose', emoji: '🌹', enabled: true }])
  assert.deepEqual(publicCatalog(merged), [
    { itemId: 'rose', name: '玫瑰', exchangePrice: 10, seconds: 0, emoji: '🌹' },
  ])
})

test('normalize keeps known choices without requiring an icon', () => {
  const saved = normalizeChoices([
    { itemId: 'rose', enabled: true },
    { itemId: 'beer', emoji: '', enabled: false },
  ], platform, [{ itemId: 'rose', emoji: '🌹', enabled: false }])
  assert.deepEqual(saved, [
    { itemId: 'rose', emoji: '🌹', seconds: 0, enabled: true },
    { itemId: 'beer', emoji: '', seconds: 0, enabled: false },
  ])
  assert.deepEqual(normalizeChoices([{ itemId: 'rose', enabled: true, seconds: 180 }], platform), [
    { itemId: 'rose', emoji: '', seconds: 180, enabled: true },
  ])
  assert.deepEqual(normalizeChoices([{ itemId: 'rose', enabled: true }], platform, [{ itemId: 'rose', seconds: 30 }]), [
    { itemId: 'rose', emoji: '', seconds: 30, enabled: true },
  ])
  assert.throws(() => normalizeChoices([{ itemId: 'rose', enabled: true, seconds: 1.5 }], platform), (error) => error.status === 400 && error.message === '时长需要是 0 到 86400 的整数秒')
  assert.throws(() => normalizeChoices([{ itemId: 'nope', enabled: true }], platform), (error) => error.status === 400 && error.message === '弹幕不正确')
  assert.throws(() => normalizeChoices([{ itemId: 'rose', emoji: '🌹🌹🌹🌹🌹🌹🌹🌹🌹', enabled: false }], platform), (error) => error.status === 400 && error.message === '图标过长')
})
