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
    { itemId: 'rose', name: '玫瑰', exchangePrice: 10, emoji: '', enabled: false },
    { itemId: 'beer', name: '啤酒', exchangePrice: 20, emoji: '🍺', enabled: true },
  ])
})

test('public catalog returns only enabled items', () => {
  const merged = mergeCatalog(platform, [{ itemId: 'rose', emoji: '🌹', enabled: true }])
  assert.deepEqual(publicCatalog(merged), [
    { itemId: 'rose', name: '玫瑰', exchangePrice: 10, emoji: '🌹' },
  ])
})

test('normalize keeps known choices and requires an emoji when enabled', () => {
  const saved = normalizeChoices([
    { itemId: 'rose', emoji: ' 🌹 ', enabled: true },
    { itemId: 'beer', emoji: '', enabled: false },
  ], platform)
  assert.deepEqual(saved, [
    { itemId: 'rose', emoji: '🌹', enabled: true },
    { itemId: 'beer', emoji: '', enabled: false },
  ])
  assert.throws(() => normalizeChoices([{ itemId: 'rose', emoji: '', enabled: true }], platform), (error) => error.status === 400 && error.message === '请为上架商品填写图标')
  assert.throws(() => normalizeChoices([{ itemId: 'nope', emoji: '🌹', enabled: true }], platform), (error) => error.status === 400 && error.message === '商品不正确')
  assert.throws(() => normalizeChoices([{ itemId: 'rose', emoji: '🌹🌹🌹🌹🌹🌹🌹🌹🌹', enabled: false }], platform), (error) => error.status === 400 && error.message === '图标过长')
})
