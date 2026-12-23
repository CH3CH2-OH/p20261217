import { randomBytes } from 'node:crypto'

export function createAdminSessions({ users }) {
  const sessions = new Map()
  return {
    login(username, password) {
      if (!users.check(username, password)) return null
      const token = randomBytes(18).toString('hex')
      sessions.set(token, String(username || '').trim())
      return token
    },
    userFor(token) {
      return sessions.get(String(token || '')) || ''
    },
    logout(token) {
      sessions.delete(String(token || ''))
    },
    dropUser(username) {
      const name = String(username || '').trim()
      for (const [token, user] of sessions) {
        if (user === name) sessions.delete(token)
      }
    },
  }
}
