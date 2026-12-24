import test from 'node:test'
import assert from 'node:assert/strict'
import { createDialoguePolicy, registerDialoguePolicy } from '../src/dialoguePolicy.js'

function fakeTime() {
  let clock = 0
  const queue = []
  let nextId = 1
  return {
    now: () => clock,
    schedule(fn, ms) {
      const id = nextId++
      queue.push({ id, at: clock + ms, fn })
      return id
    },
    cancel(id) {
      const index = queue.findIndex((item) => item.id === id)
      if (index >= 0) queue.splice(index, 1)
    },
    async advance(ms) {
      clock += ms
      for (;;) {
        queue.sort((left, right) => left.at - right.at)
        const due = queue.find((item) => item.at <= clock)
        if (!due) break
        queue.splice(queue.indexOf(due), 1)
        due.fn()
        await Promise.resolve()
      }
    },
  }
}

test('latest policy forwards one line and keeps only the newest while the host speaks', async () => {
  const sent = []
  const time = fakeTime()
  const policy = createDialoguePolicy('latest', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    deliver: async (line) => sent.push(line),
  })
  await policy.offer({ text: '第一句', nickname: '甲' })
  await policy.offer({ text: '第二句', nickname: '乙' })
  await policy.offer({ text: '第三句', nickname: '丙' })
  assert.deepEqual(sent, [{ text: '第一句', nickname: '甲' }])
  policy.spoken({ start: 0, end: 2 })
  await time.advance(1999)
  assert.equal(sent.length, 1)
  await time.advance(1)
  assert.deepEqual(sent[1], { text: '第三句', nickname: '丙' })
})

test('latest policy releases the next line when the host stays quiet', async () => {
  const sent = []
  const time = fakeTime()
  const policy = createDialoguePolicy('latest', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    deliver: async (line) => sent.push(line),
  })
  await policy.offer({ text: '第一句', nickname: '甲' })
  await policy.offer({ text: '后一句', nickname: '乙' })
  await time.advance(14999)
  assert.equal(sent.length, 1)
  await time.advance(1)
  assert.deepEqual(sent[1], { text: '后一句', nickname: '乙' })
})

test('a registered policy can replace the selection rule', async () => {
  registerDialoguePolicy('first-only', ({ deliver }) => {
    let used = false
    return {
      async offer(line) {
        if (used) return
        used = true
        await deliver(line)
      },
      spoken() {},
      reset() { used = false },
    }
  })
  const sent = []
  const policy = createDialoguePolicy('first-only', {
    deliver: async (line) => sent.push(line),
  })
  await policy.offer({ text: '留下', nickname: '甲' })
  await policy.offer({ text: '丢掉', nickname: '乙' })
  assert.deepEqual(sent, [{ text: '留下', nickname: '甲' }])
})

test('an unknown dialogue policy is rejected', () => {
  assert.throws(() => createDialoguePolicy('missing', {}), /未知的发言筛选/)
})

test('reading policy finishes the current line before a higher tier', async () => {
  const sent = []
  const returned = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    random: () => 0,
    deliver: async (line) => sent.push(line.text),
    onReturn: (line) => returned.push(line.text),
  })
  await policy.offer({ id: 'blue-1', text: '蓝', nickname: '甲', tier: 'blue', seconds: 30, sentAt: 0 })
  await policy.offer({ id: 'red-1', text: '红', nickname: '乙', tier: 'red', seconds: 30, sentAt: 1 })
  await policy.offer({ id: 'yellow-1', text: '黄', nickname: '丙', tier: 'yellow', seconds: 30, sentAt: 2 })
  assert.deepEqual(sent, ['蓝'])
  policy.spoken({ start: 0, end: 2 })
  await time.advance(3999)
  assert.deepEqual(sent, ['蓝'])
  await time.advance(1)
  assert.deepEqual(sent, ['蓝', '红'])
  policy.spoken({ start: 2, end: 3 })
  await time.advance(3000)
  assert.deepEqual(sent, ['蓝', '红', '黄'])
  assert.deepEqual(returned, [])
})

test('reading policy draws one unread ordinary line only when no paid line is waiting', async () => {
  const sent = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    random: () => 0.99,
    deliver: async (line) => sent.push(line.text),
  })
  await policy.offer({ id: 'busy', text: '占着', nickname: '丁', tier: 'blue', seconds: 30, sentAt: 0 })
  await policy.offer({ id: 'p1', text: '甲', nickname: '甲', tier: '', seconds: 0, sentAt: 1 })
  await policy.offer({ id: 'p2', text: '乙', nickname: '乙', tier: '', seconds: 0, sentAt: 2 })
  await policy.offer({ id: 'sc', text: '红', nickname: '丙', tier: 'red', seconds: 10, sentAt: 3 })
  assert.deepEqual(sent, ['占着'])
  policy.spoken({ start: 0, end: 1 })
  await time.advance(3000)
  assert.deepEqual(sent, ['占着', '红'])
  policy.spoken({ start: 1, end: 2 })
  await time.advance(3000)
  assert.deepEqual(sent, ['占着', '红', '乙'])
  policy.spoken({ start: 2, end: 3 })
  await time.advance(1000)
  assert.deepEqual(sent, ['占着', '红', '乙', '甲'])
})

test('reading policy waits two seconds after an SC reply before the next higher SC', async () => {
  const sent = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    deliver: async (line) => sent.push(line.text),
  })
  await policy.offer({ id: 'blue-1', text: '蓝', nickname: '甲', tier: 'blue', seconds: 30, sentAt: 0 })
  await policy.offer({ id: 'yellow-1', text: '黄', nickname: '乙', tier: 'yellow', seconds: 30, sentAt: 1 })
  await policy.offer({ id: 'red-1', text: '红', nickname: '丙', tier: 'red', seconds: 30, sentAt: 2 })
  await policy.offer({ id: 'plain-1', text: '普通', nickname: '丁', tier: '', seconds: 0, sentAt: 3 })
  assert.deepEqual(sent, ['蓝'])
  policy.spoken({ start: 0, end: 1 })
  await time.advance(1000)
  assert.deepEqual(sent, ['蓝'])
  await time.advance(1999)
  assert.deepEqual(sent, ['蓝'])
  await time.advance(1)
  assert.deepEqual(sent, ['蓝', '红'])
  policy.spoken({ start: 1, end: 2 })
  await time.advance(3000)
  assert.deepEqual(sent, ['蓝', '红', '黄'])
  policy.spoken({ start: 2, end: 3 })
  await time.advance(2999)
  assert.deepEqual(sent, ['蓝', '红', '黄'])
  await time.advance(1)
  assert.deepEqual(sent, ['蓝', '红', '黄', '普通'])
})

test('reading policy walks ordinary public lines after the SC area is empty', async () => {
  const sent = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    random: () => 0,
    deliver: async (line) => sent.push(line.text),
  })
  await policy.offer({ id: 'sc', text: '红', nickname: '丙', tier: 'red', seconds: 30, sentAt: 0 })
  await policy.offer({ id: 'p1', text: '甲', nickname: '甲', tier: '', seconds: 0, sentAt: 1 })
  await policy.offer({ id: 'p2', text: '乙', nickname: '乙', tier: '', seconds: 0, sentAt: 2 })
  assert.deepEqual(sent, ['红'])
  policy.spoken({ start: 0, end: 1 })
  await time.advance(3000)
  assert.deepEqual(sent, ['红', '甲'])
  policy.spoken({ start: 1, end: 2 })
  await time.advance(1000)
  assert.deepEqual(sent, ['红', '甲', '乙'])
})

test('reading policy draws a random unreplied ordinary line and skips it after the reply finishes', async () => {
  const sent = []
  const time = fakeTime()
  const rolls = [0.99, 0]
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    random: () => rolls.shift() ?? 0,
    deliver: async (line) => sent.push(line.text),
  })
  await policy.offer({ id: 'hold', text: '占着', nickname: '丁', tier: 'blue', seconds: 30, sentAt: 0 })
  await policy.offer({ id: 'p1', text: '甲', nickname: '甲', tier: '', seconds: 0, sentAt: 1 })
  await policy.offer({ id: 'p2', text: '乙', nickname: '乙', tier: '', seconds: 0, sentAt: 2 })
  policy.spoken({ start: 0, end: 1 })
  await time.advance(3000)
  assert.deepEqual(sent, ['占着', '乙'])
  policy.spoken({ start: 1, end: 2 })
  await time.advance(999)
  assert.deepEqual(sent, ['占着', '乙'])
  await time.advance(1)
  assert.deepEqual(sent, ['占着', '乙', '甲'])
  policy.spoken({ start: 2, end: 3 })
  await time.advance(1000)
  assert.deepEqual(sent, ['占着', '乙', '甲'])
})

test('reading policy waits for a new ordinary line when every current ordinary line is already replied', async () => {
  const sent = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    random: () => 0,
    deliver: async (line) => sent.push(line.text),
  })
  await policy.offer({ id: 'p1', text: '甲', nickname: '甲', tier: '', seconds: 0, sentAt: 0 })
  assert.deepEqual(sent, ['甲'])
  policy.spoken({ start: 0, end: 1 })
  await time.advance(1000)
  assert.deepEqual(sent, ['甲'])
  await policy.offer({ id: 'p2', text: '乙', nickname: '乙', tier: '', seconds: 0, sentAt: 1 })
  assert.deepEqual(sent, ['甲', '乙'])
})

test('reading policy ignores host replies on the public screen', async () => {
  const sent = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    deliver: async (line) => sent.push(line.text),
  })
  await policy.offer({ id: 'host-plain', text: '主播回复', nickname: '主播', from: 'character', tier: '', seconds: 0, sentAt: 0 })
  await policy.offer({ id: 'host-sc', text: '主播SC', nickname: '主播', from: 'character', tier: 'red', seconds: 30, sentAt: 1 })
  await policy.offer({ id: 'plain-1', text: '普通', nickname: '甲', from: 'viewer', tier: '', seconds: 0, sentAt: 2 })
  assert.deepEqual(sent, ['普通'])
})

test('reading policy returns an unread paid line when it expires and drops the oldest ordinary line past 50', async () => {
  const returned = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    random: () => 0,
    plainLimit: 2,
    deliver: async () => {},
    onReturn: (line) => returned.push(line.id),
  })
  await policy.offer({ id: 'hold', text: '占着', nickname: '甲', tier: 'blue', seconds: 100, sentAt: 0 })
  await policy.offer({ id: 'expire', text: '会过期', nickname: '乙', tier: 'green', seconds: 5, sentAt: 0 })
  await policy.offer({ id: 'a', text: 'a', nickname: '甲', tier: '', seconds: 0, sentAt: 1 })
  await policy.offer({ id: 'b', text: 'b', nickname: '乙', tier: '', seconds: 0, sentAt: 2 })
  await policy.offer({ id: 'c', text: 'c', nickname: '丙', tier: '', seconds: 0, sentAt: 3 })
  assert.deepEqual(returned, ['a'])
  await time.advance(5000)
  assert.deepEqual(returned, ['a', 'expire'])
  policy.reset()
  assert.deepEqual(returned.sort(), ['a', 'b', 'c', 'expire', 'hold'])
})

test('reading policy returns the SC still being answered when the live ends', async () => {
  const returned = []
  const settled = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    deliver: async () => {},
    onReturn: (line, reason) => returned.push([line.id, reason]),
    onSettled: (line) => settled.push(line.id),
  })
  await policy.offer({ id: 'red-1', text: '红', nickname: '甲', tier: 'red', seconds: 30, sentAt: 0 })
  policy.spoken({ start: 0, end: 2 })
  await time.advance(1000)
  assert.deepEqual(settled, [])
  policy.reset()
  assert.deepEqual(returned, [['red-1', 'ended']])
  assert.deepEqual(settled, [])
})

test('reading policy settles an SC only after the full reply finishes', async () => {
  const settled = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    deliver: async () => {},
    onSettled: (line) => settled.push(line.id),
  })
  await policy.offer({ id: 'blue-1', text: '蓝', nickname: '甲', tier: 'blue', seconds: 30, sentAt: 0 })
  policy.spoken({ start: 0, end: 2 })
  await time.advance(3999)
  assert.deepEqual(settled, [])
  await time.advance(1)
  assert.deepEqual(settled, ['blue-1'])
})

test('reading policy marks an expired waiting SC as a timeout return', async () => {
  const returned = []
  const time = fakeTime()
  const policy = createDialoguePolicy('reading', {
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    deliver: async () => {},
    onReturn: (line, reason) => returned.push([line.id, reason]),
  })
  await policy.offer({ id: 'hold', text: '占着', nickname: '甲', tier: 'blue', seconds: 100, sentAt: 0 })
  await policy.offer({ id: 'expire', text: '会过期', nickname: '乙', tier: 'green', seconds: 5, sentAt: 0 })
  await time.advance(5000)
  assert.deepEqual(returned, [['expire', 'timeout']])
})
