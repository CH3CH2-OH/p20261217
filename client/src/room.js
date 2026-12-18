export function openRoomSocket(player, onEvent, {
  WebSocket: Socket = globalThis.WebSocket,
  location = globalThis.location,
  schedule = setTimeout,
  cancel = clearTimeout,
  onStatus = () => {},
  retryDelay = 1000,
} = {}) {
  let stopped = false
  let socket = null
  let timer = null
  let attempt = 0
  const pending = []

  function greet(target) {
    target.send(JSON.stringify(player?.chatToken
      ? { type: 'hello', chatToken: player.chatToken }
      : { type: 'watch' }))
  }

  function connect() {
    timer = null
    if (stopped) return
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const target = new Socket(`${proto}//${location.host}/ws`)
    socket = target
    target.addEventListener('open', () => {
      if (target !== socket) return
      attempt = 0
      onStatus('open')
      greet(target)
      const queued = pending.splice(0)
      for (const data of queued) target.send(data)
    })
    target.addEventListener('message', (event) => {
      if (target !== socket) return
      onEvent(JSON.parse(event.data))
    })
    target.addEventListener('close', () => {
      if (stopped || target !== socket) return
      attempt += 1
      onStatus('reconnecting')
      const delay = Math.min(retryDelay * 2 ** (attempt - 1), 8000)
      timer = schedule(connect, delay)
    })
  }

  connect()

  return {
    get readyState() {
      return socket ? socket.readyState : Socket.CLOSED
    },
    send(data) {
      if (socket && socket.readyState === Socket.OPEN) {
        socket.send(data)
        return 'sent'
      }
      pending.push(data)
      return 'queued'
    },
    close() {
      stopped = true
      if (timer != null) cancel(timer)
      timer = null
      pending.splice(0)
      socket?.close()
    },
  }
}
