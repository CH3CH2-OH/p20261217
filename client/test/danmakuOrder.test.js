import test from 'node:test'
import assert from 'node:assert/strict'
import { danmakuDetailBox, danmakuDetailCopy, danmakuEntry, danmakuFlyPoint, danmakuPrice, danmakuProgress, danmakuRemain, danmakuSlot, defaultDanmakuCopy, defaultDanmakuKey, mineCanDelete, mineCardCopy, minePage, mineStillVisible, readDefaultDanmakuId, tierChoiceCopy, tierDurationCopy, writeDefaultDanmakuId } from '../src/danmakuOrder.js'

test('places a higher price to the left of cheaper danmaku', () => {
  assert.equal(danmakuSlot([20, 10], 30), 0)
  assert.equal(danmakuSlot([30, 10], 20), 1)
  assert.equal(danmakuSlot([30, 20], 10), 2)
})

test('places a new danmaku left of the same price', () => {
  assert.equal(danmakuSlot([30, 20, 20, 10], 20), 1)
})

test('centers the first hidden chip of the same tier', () => {
  const plan = danmakuEntry({
    prices: [50, 10, 10],
    price: 10,
    boxes: [{ left: 10, width: 36 }, { left: 400, width: 36 }, { left: 444, width: 36 }],
    scrollLeft: 0,
    clientWidth: 200,
    maxScroll: 500,
  })
  assert.equal(plan.slot, 1)
  assert.equal(plan.scrollLeft, 318)
  assert.equal(plan.openCenter, false)
})

test('does not scroll when the same tier is already visible', () => {
  const plan = danmakuEntry({
    prices: [30, 10, 10],
    price: 10,
    boxes: [{ left: 10, width: 36 }, { left: -80, width: 36 }, { left: 40, width: 36 }],
    scrollLeft: 0,
    clientWidth: 200,
    maxScroll: 400,
  })
  assert.equal(plan.scrollLeft, null)
  assert.equal(plan.slot, 1)
})

test('centers the first chip of the nearest tier', () => {
  const plan = danmakuEntry({
    prices: [100, 50, 10],
    price: 40,
    boxes: [{ left: 10, width: 36 }, { left: 54, width: 36 }, { left: 500, width: 36 }],
    scrollLeft: 80,
    clientWidth: 200,
    maxScroll: 400,
  })
  assert.equal(plan.slot, 2)
  assert.equal(plan.scrollLeft, 0)
  const farther = danmakuEntry({
    prices: [80, 10],
    price: 12,
    boxes: [{ left: 10, width: 36 }, { left: 360, width: 36 }],
    scrollLeft: 0,
    clientWidth: 200,
    maxScroll: 400,
  })
  assert.equal(farther.slot, 1)
  assert.equal(farther.scrollLeft, 278)
})

test('slides higher chips left and leaves the center open', () => {
  const plan = danmakuEntry({
    prices: [40, 30],
    price: 10,
    boxes: [{ left: 10, width: 36 }, { left: 54, width: 36 }],
    scrollLeft: 0,
    clientWidth: 100,
    maxScroll: 0,
    gap: 8,
    chipWidth: 36,
  })
  assert.equal(plan.slot, 2)
  assert.equal(plan.openCenter, true)
  assert.equal(plan.scrollLeft, 66)
})

test('progress ring starts full and empties as the stay time runs out', () => {
  assert.equal(danmakuProgress(60, 1000, 1000), 1)
  assert.equal(danmakuProgress(60, 1000, 31000), 0.5)
  assert.equal(danmakuProgress(60, 1000, 70000), 0)
  assert.equal(danmakuProgress(0, 1000, 9000), 1)
})

test('expanded danmaku names the tier, sender, remaining time, and text', () => {
  assert.deepEqual(danmakuDetailCopy({ tier: 'green', nickname: '星野', text: '你会推荐哪本书?', seconds: 359, sentAt: 0, now: 0 }), {
    meta: '绿色 SC · 星野 · 05:59',
    text: '你会推荐哪本书?',
  })
  assert.equal(danmakuDetailCopy({ tier: 'red', nickname: '', text: '你好', seconds: 0, sentAt: 0, now: 0 }).meta, '红色 SC · 观众')
})

test('detail uses the chat line inset on both sides', () => {
  assert.deepEqual(danmakuDetailBox({ dockLeft: 100, messageLeft: 112, screenTop: 400, dockTop: 300 }), {
    left: 12,
    right: 12,
    top: 100,
  })
  assert.deepEqual(danmakuDetailBox({ dockLeft: 100, messageLeft: 124, screenTop: 400, dockTop: 300 }), {
    left: 24,
    right: 24,
    top: 100,
  })
})

test('highest tier lands inside the track when the row is full', () => {
  const point = danmakuFlyPoint({
    chipLeft: 40,
    chipTop: 500,
    chipWidth: 0,
    chipHeight: 40,
    trackLeft: 80,
    trackTop: 490,
    trackRight: 360,
    trackBottom: 550,
  })
  assert.ok(point.left >= 80)
  assert.ok(point.left + 16 <= 360)
  assert.ok(point.top >= 490)
  assert.ok(point.top + 16 <= 550)
})

test('my sc lists only danmaku that have not disappeared', () => {
  const waiting = { tier: 'green', status: 'waiting', text: '你会推荐哪本书?', seconds: 359, sentAt: 0, price: 10 }
  assert.equal(mineStillVisible(waiting, 1000), true)
  assert.equal(mineStillVisible(waiting, 359000), false)
  assert.equal(mineStillVisible({ ...waiting, seconds: 0 }, 999999), true)
  assert.deepEqual(mineCardCopy(waiting, 0), { meta: '绿色 SC · 待回复 · 05:59', text: '你会推荐哪本书?' })
  assert.equal(mineCardCopy({ tier: 'yellow', status: 'replying', text: '岚', seconds: 30, sentAt: 0, price: 20 }, 0).meta, '黄色 SC · 正在回复')
  assert.equal(mineCardCopy({ tier: 'red', status: 'replied', text: '有', seconds: 30, sentAt: 0, price: 20 }, 0).meta, '红色 SC · 已回复')
  assert.equal(mineCardCopy({ tier: 'blue', status: 'returned', text: '结束', seconds: 30, sentAt: 0, price: 50 }, 0).meta, '蓝色 SC · 已退回')
  assert.equal(mineStillVisible({ tier: 'blue', status: 'returned', text: '结束', seconds: 30, sentAt: 0, price: 50 }, 40000), true)
  assert.equal(mineStillVisible({ tier: 'blue', status: 'replied', text: '结束', seconds: 30, sentAt: 0, price: 50 }, 40000), true)
  assert.deepEqual(mineCardCopy({ tier: 'plain', status: 'waiting', text: '4444', seconds: 0, sentAt: 0, price: 1 }, 0), { meta: '普通弹幕 · 未回复', text: '4444' })
  assert.equal(mineCardCopy({ tier: '', status: 'waiting', text: '4444', seconds: 0, sentAt: 0, price: 1 }, 0).meta, '普通弹幕 · 未回复')
  assert.equal(mineCardCopy({ tier: 'plain', status: 'replying', text: '4444', seconds: 0, sentAt: 0, price: 1 }, 0).meta, '普通弹幕 · 正在回复')
  assert.equal(mineCardCopy({ tier: 'plain', status: 'replied', text: '4444', seconds: 0, sentAt: 0, price: 1 }, 0).meta, '普通弹幕 · 已回复')
  assert.equal(mineCardCopy({ tier: 'plain', status: 'returned', text: '4444', seconds: 0, sentAt: 0, price: 1 }, 0).meta, '普通弹幕 · 未回复')
})

test('my sc shows four danmaku per page', () => {
  const items = ['7', '6', '55', '4', '444', '3']
  assert.deepEqual(minePage(items, 0), { items: ['7', '6', '55', '4'], page: 0, pages: 2, total: 6 })
  assert.deepEqual(minePage(items, 1).items, ['444', '3'])
  assert.equal(minePage(items, 9).page, 1)
  assert.equal(minePage(items.slice(0, 4), 0).pages, 1)
  assert.deepEqual(minePage([], 3), { items: [], page: 0, pages: 1, total: 0 })
})

test('only replied my sc cards can be deleted', () => {
  assert.equal(mineCanDelete({ status: 'replied' }), true)
  assert.equal(mineCanDelete({ status: 'waiting' }), false)
  assert.equal(mineCanDelete({ status: 'replying' }), false)
  assert.equal(mineCanDelete({ status: 'returned' }), false)
})

test('uses the sent price and falls back to one catalog price', () => {
  assert.equal(danmakuPrice(15, [10]), 15)
  assert.equal(danmakuPrice(0, [8]), 0)
  assert.equal(danmakuPrice(undefined, [10]), 10)
  assert.equal(danmakuPrice(undefined, [10, 20]), 0)
  assert.equal(danmakuPrice(-1, [8]), 8)
  assert.equal(danmakuPrice(1.5, [10]), 1.5)
  assert.equal(danmakuPrice(undefined, [1.5]), 1.5)
})

test('remaining time follows the original send time', () => {
  assert.equal(danmakuRemain(10, 1000, 1000), 10000)
  assert.equal(danmakuRemain(10, 1000, 6000), 5000)
  assert.equal(danmakuRemain(10, 1000, 11000), 0)
  assert.equal(danmakuRemain(0, 1000, 9000), null)
  assert.equal(danmakuRemain(undefined, 1000, 9000), null)
})

test('selected sc copy names the tier, the switch chip, and the charge', () => {
  assert.deepEqual(tierChoiceCopy({ tone: 'green', price: 100 }), {
    chip: 'SC 绿色 · 换档',
    title: '确认发送绿色 SC?',
    detail: '发送后先冻结 100 KK 币，数字人开始读取后再扣除；未读取会在弹幕消失后退回',
    price: '100 KK 币',
  })
  assert.equal(tierChoiceCopy({ tone: 'plain', price: 1 }).chip, '普通弹幕 · 换档')
  assert.equal(tierChoiceCopy({ tone: 'plain', price: 1 }).title, '确认发送普通弹幕?')
  assert.equal(tierChoiceCopy({ tone: 'plain', price: 1 }).detail, '发送后立即扣除 1 KK 币；未回复也不退回')
})

test('viewer tier duration is shown in minutes', () => {
  assert.equal(tierDurationCopy(0), '0 分钟')
  assert.equal(tierDurationCopy(30), '0.5 分钟')
  assert.equal(tierDurationCopy(180), '3 分钟')
  assert.equal(tierDurationCopy(300), '5 分钟')
  assert.equal(tierDurationCopy(500), '8.3 分钟')
  assert.equal(tierDurationCopy(undefined), '0 分钟')
  assert.equal(tierDurationCopy(1.5), '0 分钟')
})

test('default danmaku copy names the tier and the per-message price', () => {
  assert.equal(
    defaultDanmakuCopy({ name: '蓝色SC', price: 10 }),
    '已选择蓝色SC档位弹幕(10kk币/条)为默认弹幕，后续每次固定发送该档位弹幕',
  )
  assert.equal(
    defaultDanmakuCopy({ name: '普通弹幕', price: 1 }),
    '已选择普通弹幕档位弹幕(1kk币/条)为默认弹幕，后续每次固定发送该档位弹幕',
  )
})

test('default danmaku id is stored and cleared in the given store', () => {
  const store = {
    data: new Map(),
    getItem(key) { return this.data.has(key) ? this.data.get(key) : null },
    setItem(key, value) { this.data.set(key, String(value)) },
    removeItem(key) { this.data.delete(key) },
  }
  assert.equal(readDefaultDanmakuId(store), '')
  writeDefaultDanmakuId(store, 'item-blue')
  assert.equal(store.getItem(defaultDanmakuKey), 'item-blue')
  assert.equal(readDefaultDanmakuId(store), 'item-blue')
  writeDefaultDanmakuId(store, '')
  assert.equal(readDefaultDanmakuId(store), '')
  assert.equal(store.getItem(defaultDanmakuKey), null)
})
