export function openRoomSocket(player, onEvent) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(`${proto}//${location.host}/ws`)
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify(player?.chatToken
      ? { type: 'hello', chatToken: player.chatToken }
      : { type: 'watch' }))
  })
  ws.addEventListener('message', (event) => onEvent(JSON.parse(event.data)))
  return ws
}
