export function kkAmount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  const scaled = value * 100
  const cents = Math.round(scaled)
  if (Math.abs(scaled - cents) > 1e-6) return null
  return cents / 100
}

export function isKkAmount(value) {
  return kkAmount(value) !== null
}
