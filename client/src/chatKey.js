export function createChatKey(cryptoLike = globalThis.crypto) {
  if (typeof cryptoLike?.randomUUID === 'function') return cryptoLike.randomUUID()
  const bytes = new Uint8Array(16)
  cryptoLike.getRandomValues(bytes)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
