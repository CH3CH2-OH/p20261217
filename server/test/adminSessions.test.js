import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminSessions } from '../src/adminSessions.js'

test('login issues a session and logout or password user drop clears it', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'admin-session-')), 'adminUsers.json')
  const users = createAdminUsers({ file })
  const sessions = createAdminSessions({ users })
  assert.equal(sessions.login('admin', 'bad'), null)
  const token = sessions.login('admin', 'admin')
  assert.equal(typeof token, 'string')
  assert.equal(sessions.userFor(token), 'admin')
  sessions.logout(token)
  assert.equal(sessions.userFor(token), '')
  const again = sessions.login('admin', 'admin')
  sessions.dropUser('admin')
  assert.equal(sessions.userFor(again), '')
})
