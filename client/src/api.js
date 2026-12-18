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
    getSchedule: () => request('/api/admin/schedule'),
    saveSchedule: (value) => request('/api/admin/schedule', { method: 'PUT', body: JSON.stringify(value) }),
    getFunloom: () => request('/api/admin/funloom'),
    saveFunloom: (value) => request('/api/admin/funloom', { method: 'PUT', body: JSON.stringify(value) }),
    getGuhwoo: () => request('/api/admin/config'),
    saveGuhwoo: (value) => request('/api/admin/config', { method: 'PUT', body: JSON.stringify(value) }),
    voices: () => request('/api/admin/voices'),
    liveAdmin: () => request('/api/admin/live'),
    startLive: () => request('/api/live', { method: 'POST' }),
    stopLive: () => request('/api/live', { method: 'DELETE' }),
    controlLive: (value) => request('/api/live/control', { method: 'POST', body: JSON.stringify(value) }),
  }
}
