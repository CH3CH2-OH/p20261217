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

export function addKk(left, right) {
  const a = kkAmount(left)
  const b = kkAmount(right)
  if (a === null || b === null) return null
  return kkAmount(Math.round((a + b) * 100) / 100)
}

export function subKk(left, right) {
  const a = kkAmount(left)
  const b = kkAmount(right)
  if (a === null || b === null) return null
  const next = Math.round((a - b) * 100) / 100
  if (next < 0) return null
  return kkAmount(next)
}
