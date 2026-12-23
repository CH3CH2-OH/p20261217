import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function run(script, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(root, 'scripts', script), ...args], { encoding: 'utf8' })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

test('export command stops and names a missing avatar', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/api/admin/login') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ token: 't' }))
      return
    }
    if (req.url === '/api/admin/recordings/pending') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ recordings: [{ id: 'roles/roleA/1.flv' }] }))
      return
    }
    res.writeHead(409, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: '导出文件不完整', missing: ['avatars/a.jpg'] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'record-export-'))
  const result = await run('record-export.js', ['--base', `http://127.0.0.1:${port}`, '--out', out, '--user', 'admin', '--password', 'admin'])
  server.close()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /avatars\/a\.jpg/)
})
