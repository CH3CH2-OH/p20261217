import test from 'node:test'
import assert from 'node:assert/strict'
import { createTencentModerator } from '../src/tencentModeration.js'

function moderator(moderateText, ready = true) {
  return createTencentModerator({
    loadConfig: () => ({ enabled: true, secretId: 'id', secretKey: 'key', bizType: 'live_chat', region: 'ap-guangzhou' }),
    ready: () => ready,
    moderateText,
    timeoutMs: 30,
  })
}

test('disabled moderation skips the tencent call', async () => {
  let called = 0
  const review = moderator(async () => {
    called += 1
    return { Suggestion: 'Block' }
  }, false)
  assert.deepEqual(await review.review('你好', 'chat-1'), { allow: true })
  assert.equal(called, 0)
})

test('pass allows the comment and block or review rejects it', async () => {
  assert.deepEqual(await moderator(async () => ({ Suggestion: 'Pass' })).review('你好', 'chat-1'), { allow: true })
  assert.deepEqual(await moderator(async () => ({ Suggestion: 'Block' })).review('坏评论', 'chat-2'), { allow: false })
  assert.deepEqual(await moderator(async () => ({ Suggestion: 'Review' })).review('可疑评论', 'chat-3'), { allow: false })
})

test('tencent errors, missing suggestion and timeout all fail open', async () => {
  assert.deepEqual(await moderator(async () => { throw new Error('欠费') }).review('你好', 'chat-1'), { allow: true })
  assert.deepEqual(await moderator(async () => ({})).review('你好', 'chat-2'), { allow: true })
  assert.deepEqual(await moderator(() => new Promise(() => {})).review('你好', 'chat-3'), { allow: true })
})

test('review sends base64 content and the saved policy fields', async () => {
  const calls = []
  const review = moderator(async (payload) => {
    calls.push(payload)
    return { Suggestion: 'Pass' }
  })
  await review.review('这件有蓝色吗', 'chat-9')
  assert.equal(calls[0].Content, Buffer.from('这件有蓝色吗', 'utf8').toString('base64'))
  assert.equal(calls[0].BizType, 'live_chat')
  assert.equal(calls[0].Type, 'TEXT')
  assert.equal(calls[0].SourceLanguage, 'zh')
  assert.equal(calls[0].DataId, 'chat-9')
})
