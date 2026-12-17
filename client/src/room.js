export function openRoomSocket(player, onEvent) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const ws = new WebSocket(`${proto}//${location.host}/ws`)
  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({
      type: 'hello',
      playerId: player.id,
      nickname: player.nickname,
      avatarUrl: player.avatarUrl,
    }))
  })
  ws.addEventListener('message', (event) => onEvent(JSON.parse(event.data)))
  return ws
}
