import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createMuteStore } from '../src/muteStore.js'

function store(now = () => 1000) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mutes-'))
  return { dataDir, mutes: createMuteStore({ dataDir, now }) }
}

test('a mute blocks the player until the duration ends', () => {
  let stamp = 1000
  const { mutes } = store(() => stamp)
  const saved = mutes.mute({ playerId: 'p2', nickname: '小北', minutes: 10, reportId: 'r1' })
  assert.equal(saved.muted, true)
  assert.equal(saved.notice, '禁止发言 10分钟，原因：因发言不当，被其他用户举报弹幕')
  assert.equal(mutes.current('p2').muted, true)
  stamp = 1000 + 10 * 60 * 1000
  assert.equal(mutes.current('p2').muted, false)
})

test('an active mute can be listed and lifted', () => {
  const { mutes } = store()
  mutes.mute({ playerId: 'p2', nickname: '小北', minutes: 10, reportId: 'r1' })
  const listed = mutes.list()
  assert.equal(listed.length, 1)
  assert.equal(listed[0].nickname, '小北')
  assert.equal(listed[0].minutes, 10)
  assert.equal(listed[0].reason, '因发言不当，被其他用户举报弹幕')
  const lifted = mutes.unmute('p2')
  assert.deepEqual(lifted, { ok: true })
  assert.equal(mutes.current('p2').muted, false)
  assert.equal(mutes.list().length, 0)
  assert.throws(() => mutes.unmute('missing'), /没有这条限制/)
})

test('mute duration must be a whole number of minutes', () => {
  const { mutes } = store()
  assert.throws(() => mutes.mute({ playerId: 'p2', nickname: '小北', minutes: 0 }), /限制时长/)
  assert.throws(() => mutes.mute({ playerId: '', nickname: '小北', minutes: 10 }), /找不到要限制的用户/)
})
