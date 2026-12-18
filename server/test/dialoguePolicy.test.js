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
