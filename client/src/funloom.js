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

export function callbackProblem(result, expectedState, expectedExternalUserId) {
  if (result.error === 'access_denied') return '已取消 Funloom 登录'
  if (result.error) return 'Funloom 登录未完成'
  if (!expectedState || result.state !== expectedState) return '登录状态已失效，请重新点击 Funloom 登录'
  if (result.externalUserId && expectedExternalUserId && result.externalUserId !== expectedExternalUserId) {
    return '登录状态已失效，请重新点击 Funloom 登录'
  }
  if (!result.code) return '没有收到 Funloom 授权码'
  return ''
}

export function viewerExternalUserId(existing) {
  if (typeof existing === 'string' && /^viewer-[a-z0-9]{8,64}$/.test(existing)) return existing
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `viewer-${hex}`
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
