import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminUsers } from '../src/adminUsers.js'

function store() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'admin-users-')), 'adminUsers.json')
  return { file, users: createAdminUsers({ file }) }
}

test('missing user file starts with admin admin', () => {
  const { users } = store()
  assert.deepEqual(users.list(), [{ username: 'admin', password: 'admin' }])
  assert.equal(users.check('admin', 'admin'), true)
  assert.equal(users.check('admin', 'nope'), false)
})

test('users can be added, shown, updated, and deleted except admin', () => {
  const { users } = store()
  users.add({ username: '  bob  ', password: 'secret' })
  assert.deepEqual(users.list(), [
    { username: 'admin', password: 'admin' },
    { username: 'bob', password: 'secret' },
  ])
  users.setPassword('bob', 'next')
  assert.equal(users.check('bob', 'next'), true)
  users.remove('bob')
  assert.deepEqual(users.list(), [{ username: 'admin', password: 'admin' }])
  assert.throws(() => users.remove('admin'), /admin 账户不能删除/)
  assert.throws(() => users.add({ username: 'admin', password: 'x' }), /用户名已存在/)
  assert.throws(() => users.add({ username: '  ', password: 'x' }), /请填写用户名/)
  assert.throws(() => users.add({ username: 'cara', password: '' }), /请填写密码/)
})
