import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminUsers } from '../src/adminUsers.js'

export function adminUsersFor(root) {
  const dir = root || fs.mkdtempSync(path.join(os.tmpdir(), 'admin-users-'))
  return createAdminUsers({ file: path.join(dir, 'data', 'adminUsers.json') })
}

export async function adminLogin(base, username = 'admin', password = 'admin') {
  const response = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json()
  return { response, body, headers: { authorization: `Bearer ${body.token}`, 'content-type': 'application/json' } }
}
