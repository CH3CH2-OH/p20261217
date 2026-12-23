export function watchReturnUrl(raw, pageOrigin) {
  const value = String(raw || '').trim()
  if (!value) return ''
  try {
    const url = new URL(value, pageOrigin)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.origin === pageOrigin) return ''
    return url.href
  } catch {
    return ''
  }
}
