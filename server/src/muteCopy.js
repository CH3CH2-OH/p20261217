export function muteDurationCopy(remainMs) {
  const minutes = Math.max(1, Math.ceil(Number(remainMs) / 60000) || 1)
  if (minutes < 60) return `${minutes}分钟`
  const hours = Math.floor(minutes / 60)
  const restMinutes = minutes % 60
  if (hours < 24) return restMinutes ? `${hours}小时${restMinutes}分钟` : `${hours}小时`
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  if (!restHours && !restMinutes) return `${days}天`
  if (!restMinutes) return `${days}天${restHours}小时`
  return `${days}天${restHours}小时${restMinutes}分钟`
}

export function muteNotice(remainMs) {
  return `禁止发言 ${muteDurationCopy(remainMs)}，原因：因发言不当，被其他用户举报弹幕`
}
