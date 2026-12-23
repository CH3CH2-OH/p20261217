import fs from 'node:fs'
import path from 'node:path'

function arg(name, fallback = '') {
  const index = process.argv.indexOf(name)
  return index >= 0 ? String(process.argv[index + 1] || '') : fallback
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

const base = arg('--base').replace(/\/$/, '')
const out = arg('--out')
const onlyId = arg('--id')
const user = arg('--user', process.env.LIVE_ADMIN_USER || '')
const password = arg('--password', process.env.LIVE_ADMIN_PASSWORD || '')
if (!base || !out) fail('需要 --base 和 --out')
if (!user || !password) fail('需要 --user/--password 或 LIVE_ADMIN_USER/LIVE_ADMIN_PASSWORD')

const login = await fetch(base + '/api/admin/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: user, password }),
})
const loginBody = await login.json().catch(() => ({}))
if (!login.ok || !loginBody.token) fail(loginBody.error || '登录失败')
const headers = { authorization: `Bearer ${loginBody.token}` }

const pendingRes = await fetch(base + '/api/admin/recordings/pending', { headers })
const pendingBody = await pendingRes.json().catch(() => ({}))
if (!pendingRes.ok) fail(pendingBody.error || '读取待烧录列表失败')
const recordings = (pendingBody.recordings || []).filter((item) => !onlyId || item.id === onlyId)
if (onlyId && recordings.length === 0) fail(`没有待烧录录像 ${onlyId}`)

fs.mkdirSync(out, { recursive: true })
const items = []
for (const item of recordings) {
  const packed = await fetch(base + '/api/admin/recordings/pack/' + encodeURIComponent(item.id), { headers })
  const pack = await packed.json().catch(() => ({}))
  if (!packed.ok) {
    const missing = Array.isArray(pack.missing) ? pack.missing.join('、') : ''
    fail(missing || pack.error || `导出失败 ${item.id}`)
  }
  for (const file of pack.files || []) {
    const dest = path.join(out, ...String(file.name).split('/'))
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, Buffer.from(String(file.data || ''), 'base64'))
  }
  items.push({ id: item.id })
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ items }, null, 2) + '\n')
console.log(`exported ${items.length}`)
