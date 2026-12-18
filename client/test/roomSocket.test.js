import test from 'node:test'
import assert from 'node:assert/strict'
import { openRoomSocket } from '../src/room.js'

function fakeWebSocket() {
  const sockets = []
  class Socket {
    static CONNECTING = 0
    static OPEN = 1
    static CLOSED = 3
    constructor(url) {
      this.url = url
      this.readyState = Socket.CONNECTING
      this.listeners = new Map()
      this.sent = []
      sockets.push(this)
    }
    addEventListener(type, fn) {
      const list = this.listeners.get(type) || []
      list.push(fn)
      this.listeners.set(type, list)
    }
    send(data) {
      if (this.readyState !== Socket.OPEN) throw new Error('not open')
      this.sent.push(data)
    }
    close() {
      if (this.readyState === Socket.CLOSED) return
      this.readyState = Socket.CLOSED
      this.dispatch('close')
    }
    dispatch(type, event = {}) {
      for (const fn of this.listeners.get(type) || []) fn(event)
    }
    open() {
      this.readyState = Socket.OPEN
      this.dispatch('open')
    }
  }
  return { Socket, sockets }
}

function install(player, onEvent = () => {}, onStatus = () => {}) {
  const { Socket, sockets } = fakeWebSocket()
  const timers = []
  const room = openRoomSocket(player, onEvent, {
    WebSocket: Socket,
    location: { protocol: 'http:', host: 'localhost:5173' },
    schedule: (fn, delay) => {
      timers.push({ fn, delay })
      return timers.length
    },
    cancel: () => {},
    onStatus,
  })
  return { room, sockets, timers }
}

test('room socket reconnects after a drop and greets again', () => {
  const { room, sockets, timers } = install({ chatToken: 'token-1' })
  assert.equal(sockets[0].url, 'ws://localhost:5173/ws')
  sockets[0].open()
  assert.deepEqual(JSON.parse(sockets[0].sent[0]), { type: 'hello', chatToken: 'token-1' })
  sockets[0].close()
  assert.equal(timers[0].delay, 1000)
  timers[0].fn()
  sockets[1].open()
  assert.deepEqual(JSON.parse(sockets[1].sent[0]), { type: 'hello', chatToken: 'token-1' })
  room.close()
})

test('a chat sent while the socket is closed goes out once after hello', () => {
  const { room, sockets, timers } = install({ chatToken: 'token-1' })
  sockets[0].open()
  sockets[0].close()
  const delivery = room.send(JSON.stringify({ type: 'chat', text: '2222' }))
  assert.equal(delivery, 'queued')
  timers[0].fn()
  sockets[1].open()
  assert.deepEqual(sockets[1].sent.map((item) => JSON.parse(item)), [
    { type: 'hello', chatToken: 'token-1' },
    { type: 'chat', text: '2222' },
  ])
  room.close()
})

test('closing the room socket does not reconnect or flush a queued chat', () => {
  const { room, sockets, timers } = install(null)
  sockets[0].open()
  assert.deepEqual(JSON.parse(sockets[0].sent[0]), { type: 'watch' })
  sockets[0].close()
  room.send(JSON.stringify({ type: 'chat', text: '2222' }))
  room.close()
  assert.equal(sockets.length, 1)
  for (const timer of timers) timer.fn()
  assert.equal(sockets.length, 1)
})
