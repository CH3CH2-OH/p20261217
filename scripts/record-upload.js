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

function mp4For(dir, id) {
  const mp4Id = id.toLowerCase().endsWith('.mp4') ? id : id.replace(/\.[^.]+$/, '.mp4')
  const full = path.join(dir, ...mp4Id.split('/'))
  return fs.existsSync(full) ? { id: mp4Id, full } : null
}

const base = arg('--base').replace(/\/$/, '')
const dir = arg('--dir')
const onlyId = arg('--id')
const user = arg('--user', process.env.LIVE_ADMIN_USER || '')
const password = arg('--password', process.env.LIVE_ADMIN_PASSWORD || '')
if (!base || !dir) fail('需要 --base 和 --dir')
if (!user || !password) fail('需要 --user/--password 或 LIVE_ADMIN_USER/LIVE_ADMIN_PASSWORD')

const manifestFile = path.join(dir, 'manifest.json')
const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { items: [] }
const items = (manifest.items || []).filter((item) => !onlyId || item.id === onlyId || item.id.replace(/\.[^.]+$/, '') === onlyId.replace(/\.[^.]+$/, ''))
if (!items.length) fail('没有可回传的烧录清单')

const login = await fetch(base + '/api/admin/login', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: user, password }),
})
const loginBody = await login.json().catch(() => ({}))
if (!login.ok || !loginBody.token) fail(loginBody.error || '登录失败')

let uploaded = 0
for (const item of items) {
  const mp4 = mp4For(dir, item.id)
  if (!mp4) fail(`缺少烧录后的 MP4 ${item.id}`)
  const bytes = fs.readFileSync(mp4.full)
  const response = await fetch(base + '/api/admin/recordings/burned/' + encodeURIComponent(item.id), {
    method: 'POST',
    headers: { authorization: `Bearer ${loginBody.token}` },
    body: bytes,
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) fail(body.error || `回传失败 ${item.id}`)
  uploaded += 1
}
console.log(`uploaded ${uploaded}`)
