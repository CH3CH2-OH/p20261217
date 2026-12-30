import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminAccess, isLocalAdminIp } from '../src/adminAccess.js'

function start(randomPath = () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-access-'))
  const file = path.join(root, 'adminAccess.json')
  return { file, access: createAdminAccess({ file, randomPath }) }
}

test('missing access file generates a complex admin path and empty allow list', () => {
  const { file, access } = start()
  assert.equal(access.path(), '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
  assert.deepEqual(access.allowIps(), [])
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).path, '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
})

test('saved path is reused on the next load', () => {
  const { file } = start()
  const again = createAdminAccess({ file, randomPath: () => '/m/bbbbbbbbbbbbbbbbbbbbbbbb' })
  assert.equal(again.path(), '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
})

test('localhost is always allowed and listed remote ips are allowed', () => {
  const { access } = start()
  assert.equal(isLocalAdminIp('127.0.0.1'), true)
  assert.equal(isLocalAdminIp('::1'), true)
  assert.equal(access.allowed('127.0.0.1'), true)
  assert.equal(access.allowed('::1'), true)
  assert.equal(access.allowed('203.0.113.8'), false)
  access.saveAllowIps([' 203.0.113.8 ', '::ffff:203.0.113.8'], '127.0.0.1')
  assert.deepEqual(access.allowIps(), ['203.0.113.8'])
  assert.equal(access.allowed('203.0.113.8'), true)
  assert.equal(access.allowed('198.51.100.4'), false)
})

test('allowPrivateLan keeps public remote ips blocked but permits private lan addresses', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-access-lan-'))
  const file = path.join(root, 'adminAccess.json')
  const access = createAdminAccess({ file, randomPath: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa', allowPrivateLan: true })
  assert.equal(access.allowed('192.168.10.155'), true)
  assert.equal(access.allowed('10.0.0.8'), true)
  assert.equal(access.allowed('172.16.4.2'), true)
  assert.equal(access.allowed('::ffff:192.168.1.20'), true)
  assert.equal(access.allowed('203.0.113.8'), false)

  const strict = createAdminAccess({ file, randomPath: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa' })
  assert.equal(strict.allowed('192.168.10.155'), false)
  assert.equal(strict.allowed('203.0.113.8'), false)
})

test('saving allow ips rejects invalid values and refuses to drop the current remote ip', () => {
  const { access } = start()
  access.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  assert.throws(() => access.saveAllowIps(['not-an-ip'], '127.0.0.1'), /IP/)
  assert.throws(() => access.saveAllowIps([], '203.0.113.8'), /不能删除当前访问 IP/)
  access.saveAllowIps(['127.0.0.1', '::1'], '127.0.0.1')
  assert.deepEqual(access.allowIps(), [])
})
