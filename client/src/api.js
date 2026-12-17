export function api(base, tokenReader, fetchImpl = fetch) {
  async function request(pathname, options = {}) {
    const response = await fetchImpl(base + pathname, {
      ...options,
      headers: {
        authorization: `Bearer ${tokenReader()}`,
        'content-type': 'application/json',
        ...(options.headers || {}),
      },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || String(response.status))
    return body
  }
  return {
    getFunloom: () => request('/api/admin/funloom'),
    saveFunloom: (value) => request('/api/admin/funloom', { method: 'PUT', body: JSON.stringify(value) }),
    getGuhwoo: () => request('/api/admin/config'),
    saveGuhwoo: (value) => request('/api/admin/config', { method: 'PUT', body: JSON.stringify(value) }),
    voices: () => request('/api/admin/voices'),
  }
}
