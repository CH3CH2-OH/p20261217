export async function loadAdminMedia(src, tokenReader, fetchImpl = fetch) {
  const value = String(src || '')
  if (!value.startsWith('/api/admin/')) return value
  const response = await fetchImpl(value, {
    headers: { authorization: `Bearer ${tokenReader()}` },
  })
  if (!response.ok) {
    throw Object.assign(new Error('请先登录'), { status: response.status })
  }
  return URL.createObjectURL(await response.blob())
}
