import test from 'node:test'
import assert from 'node:assert/strict'
import { createFaceDirector } from '../src/faceSwitch.js'

const rules = {
  autoSwitch: true,
  autoSwitchCooldown: 2,
  voiceSource: 'platform',
  faces: [
    { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
    { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '被惹急了、作势要走', maxRounds: '1' },
  ],
}

test('viewer naming a reachable face switches after the round', () => {
  const director = createFaceDirector(rules)
  assert.deepEqual(director.finishRound({ viewerText: '请站起来', replyText: '好' }), { image: 'face2' })
  director.noteImage('face2')
  assert.equal(director.currentSdkId(), 'face2')
})

test('condition does not switch when auto switch is off', () => {
  const director = createFaceDirector({ ...rules, autoSwitch: false })
  director.noteImage('face2')
  assert.equal(director.finishRound({ viewerText: '你怎么了', replyText: '我被惹急了' }), null)
})

test('auto switch respects stay rounds and cooldown', () => {
  const director = createFaceDirector(rules)
  assert.deepEqual(director.finishRound({ viewerText: '你太过分了', replyText: '我被惹急了' }), { image: 'face2' })
  director.noteImage('face2')
  assert.deepEqual(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), { image: 'character' })
  director.noteImage('character')
  assert.equal(director.finishRound({ viewerText: '你又怎么了', replyText: '我被惹急了' }), null)
})

test('client voice never switches faces', () => {
  const director = createFaceDirector({ ...rules, voiceSource: 'client' })
  assert.equal(director.finishRound({ viewerText: '请站起来', replyText: '好' }), null)
})

test('auto switch stays for the saved round count', () => {
  const director = createFaceDirector({
    ...rules,
    faces: [
      { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
      { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '被惹急了、作势要走', maxRounds: '5' },
    ],
  })
  assert.deepEqual(director.finishRound({ viewerText: '你太过分了', replyText: '我被惹急了' }), { image: 'face2' })
  director.noteImage('face2')
  for (let round = 0; round < 4; round += 1) {
    assert.equal(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), null)
  }
  assert.deepEqual(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), { image: 'character' })
})

test('blank stay rounds do not count down', () => {
  const director = createFaceDirector({
    ...rules,
    faces: [
      { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
      { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '被惹急了、作势要走', maxRounds: '' },
    ],
  })
  assert.deepEqual(director.finishRound({ viewerText: '你太过分了', replyText: '我被惹急了' }), { image: 'face2' })
  director.noteImage('face2')
  assert.equal(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), null)
})
