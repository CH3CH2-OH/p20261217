import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLiveControl } from '../src/liveControl.js'

test('a segment keeps the line, action and duration', () => {
  const message = buildLiveControl({
    type: 'segment',
    say: ' 欢迎来到直播间 ',
    prompt: '她微笑着挥手',
    seconds: 5,
    lastFrame: 'sofa',
    policy: 'interrupt',
  })
  assert.equal(message.type, 'segment')
  assert.equal(message.say, '欢迎来到直播间')
  assert.equal(message.prompt, '她微笑着挥手')
  assert.equal(message.seconds, 5)
  assert.equal(message.last_frame, 'sofa')
  assert.equal(message.policy, 'interrupt')
  assert.match(message.id, /^s-/)
})

test('image, cancel, typing and persona updates have a fixed shape', () => {
  assert.deepEqual(buildLiveControl({ type: 'image', image: 'sofa' }), { type: 'image', image: 'sofa' })
  assert.deepEqual(buildLiveControl({ type: 'cancel' }), { type: 'cancel' })
  assert.deepEqual(buildLiveControl({ type: 'typing' }), { type: 'typing' })
  assert.deepEqual(buildLiveControl({ type: 'session.update', persona: '新的人设' }), { type: 'session.update', persona: '新的人设' })
  const added = buildLiveControl({
    type: 'image.add',
    imageId: 'desk',
    image: 'https://example.com/desk.jpg',
    description: '一张桌子',
  })
  assert.deepEqual(added, {
    type: 'image.add',
    image_id: 'desk',
    image: 'https://example.com/desk.jpg',
    description: '一张桌子',
  })
})

test('several shots and an audio file can be sent as one segment', () => {
  const shots = buildLiveControl({ type: 'segment', say: '先近后远', prompt: '特写[SHOT_SEP]全景', seconds: '5, 4' })
  assert.deepEqual(shots.seconds, [5, 4])
  const audio = buildLiveControl({ type: 'segment', say: '你好', audioUrl: 'https://example.com/hello.mp3' })
  assert.deepEqual(audio.audio, { url: 'https://example.com/hello.mp3' })
  assert.equal(audio.prompt, undefined)
})

test('invalid live controls name the problem', () => {
  assert.throws(() => buildLiveControl({ type: 'segment', say: '' }), (error) => error.status === 400 && error.message === '台词不能为空')
  assert.throws(() => buildLiveControl({ type: 'image', image: '角色 图' }), (error) => error.message === '场景编号不正确')
  assert.throws(() => buildLiveControl({ type: 'nope' }), (error) => error.message === '不支持的临场操作')
})
