import { readJson, writeJsonAtomic } from './atomicJson.js'

function text(value) {
  return String(value || '').trim()
}

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 })
}

export function createAdminUsers({ file }) {
  function read() {
    const raw = readJson(file, null)
    if (!Array.isArray(raw) || raw.length === 0) {
      const seeded = [{ username: 'admin', password: 'admin' }]
      writeJsonAtomic(file, seeded)
      return seeded
    }
    return raw.map((item) => ({ username: text(item?.username), password: String(item?.password || '') }))
      .filter((item) => item.username && item.password)
  }
  function write(users) {
    writeJsonAtomic(file, users)
    return users
  }
  if (!readJson(file, null)) write([{ username: 'admin', password: 'admin' }])
  return {
    list() {
      return read()
    },
    find(username) {
      return read().find((item) => item.username === text(username)) || null
    },
    check(username, password) {
      const user = this.find(username)
      return Boolean(user && user.password === String(password || ''))
    },
    add({ username, password }) {
      const name = text(username)
      const pass = String(password || '')
      if (!name) fail('请填写用户名')
      if (!pass) fail('请填写密码')
      const users = read()
      if (users.some((item) => item.username === name)) fail('用户名已存在')
      users.push({ username: name, password: pass })
      return write(users)
    },
    setPassword(username, password) {
      const name = text(username)
      const pass = String(password || '')
      if (!pass) fail('请填写密码')
      const users = read()
      const user = users.find((item) => item.username === name)
      if (!user) fail('没有这个用户')
      user.password = pass
      return write(users)
    },
    remove(username) {
      const name = text(username)
      if (name === 'admin') fail('admin 账户不能删除')
      const users = read()
      if (!users.some((item) => item.username === name)) fail('没有这个用户')
      return write(users.filter((item) => item.username !== name))
    },
  }
}
