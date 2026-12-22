export function reportedLine(nickname, text) {
  return `${String(nickname || '玩家').trim() || '玩家'}：${String(text || '')}`
}
