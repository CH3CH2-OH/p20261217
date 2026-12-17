export function displayName(player) {
  if (player.nickname) return player.nickname
  return `玩家${String(player.id).slice(0, 6)}`
}

export function loginMessage(errorCode) {
  if (errorCode === 'NOT_HOSTED') {
    return '请从 funloom hosted dev 打印的调试链接，或 Funloom 预览入口进入'
  }
  return 'Funloom 登录失败'
}

export async function connectPlayer(publicConfig) {
  if (!publicConfig.configured) throw new Error('请先在管理后台填写 Funloom 登录参数')
  const { connectHostedGame } = await import('@funloom/sdk/hosted')
  const options = { appId: publicConfig.appId, timeoutMs: 10_000 }
  if (publicConfig.hostOrigin) options.hostOrigin = publicConfig.hostOrigin
  const game = await connectHostedGame(options)
  const player = await game.user.get()
  return { game, player }
}
