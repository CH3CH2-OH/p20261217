export function api(base, tokenReader, fetchImpl = fetch) {
  async function request(pathname, options = {}) {
    const raw = typeof Blob !== 'undefined' && options.body instanceof Blob
    const response = await fetchImpl(base + pathname, {
      ...options,
      headers: {
        authorization: `Bearer ${tokenReader()}`,
        ...(raw ? {} : { 'content-type': 'application/json' }),
        ...(options.headers || {}),
      },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(body.error || String(response.status))
      error.status = response.status
      if (body.conflicts) error.conflicts = body.conflicts
      throw error
    }
    return body
  }
  return {
    recordings: () => request('/api/admin/recordings'),
    exportRecording: (id) => request(`/api/admin/recordings/export/${encodeURIComponent(id)}`),
    exportRecordingZip: (id) => `/api/admin/recordings/export-zip/${encodeURIComponent(id)}`,
    getBurn: () => request('/api/admin/burn'),
    getBurnEnv: () => request('/api/admin/burn/env'),
    setupBurnEnv: () => request('/api/admin/burn/env/setup', { method: 'POST' }),
    startBurn: (id) => request('/api/admin/burn/start', { method: 'POST', body: JSON.stringify({ id }) }),
    pauseBurn: (id) => request('/api/admin/burn/pause', { method: 'POST', body: JSON.stringify({ id }) }),
    resumeBurn: (id) => request('/api/admin/burn/resume', { method: 'POST', body: JSON.stringify({ id }) }),
    importBurnFile: (file, recordingId, kind) => request('/api/admin/burn/import', {
      method: 'POST',
      headers: {
        'content-type': file.type || 'application/octet-stream',
        'x-filename': encodeURIComponent(file.name),
        'x-recording-id': encodeURIComponent(recordingId),
        'x-kind': kind,
      },
      body: file,
    }),
    showRecording: (id, shown) => request(`/api/admin/recordings/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ shown }) }),
    setRecordingTitle: (id, title) => request(`/api/admin/recordings/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ title }) }),
    deleteRecording: (id) => request(`/api/admin/recordings/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    roleRecordings: (roleId) => request(`/api/admin/roles/${encodeURIComponent(roleId)}/recordings`),
    uploadRoleRecording: (roleId, file) => request(`/api/admin/roles/${encodeURIComponent(roleId)}/recordings`, {
      method: 'POST',
      headers: { 'content-type': file.type || 'application/octet-stream', 'x-filename': encodeURIComponent(file.name) },
      body: file,
    }),
    getSchedule: () => request('/api/admin/schedule'),
    saveSchedule: (value) => request('/api/admin/schedule', { method: 'PUT', body: JSON.stringify(value) }),
    getProducts: () => request('/api/admin/products'),
    saveProducts: (value) => request('/api/admin/products', { method: 'PUT', body: JSON.stringify(value) }),
    refreshProducts: () => request('/api/admin/products/refresh', { method: 'POST' }),
    getReports: () => request('/api/admin/reports'),
    muteReport: (id, value) => request(`/api/admin/reports/${encodeURIComponent(id)}/mute`, { method: 'POST', body: JSON.stringify(value) }),
    getMutes: () => request('/api/admin/mutes'),
    unmute: (playerId) => request(`/api/admin/mutes/${encodeURIComponent(playerId)}`, { method: 'DELETE' }),
    getFunloom: () => request('/api/admin/funloom'),
    saveFunloom: (value) => request('/api/admin/funloom', { method: 'PUT', body: JSON.stringify(value) }),
    getRoles: () => request('/api/admin/roles'),
    createRole: () => request('/api/admin/roles', { method: 'POST' }),
    copyRole: (id) => request(`/api/admin/roles/${encodeURIComponent(id)}/copy`, { method: 'POST' }),
    activateRole: (id) => request(`/api/admin/roles/${encodeURIComponent(id)}/activate`, { method: 'POST' }),
    deleteRole: (id) => request(`/api/admin/roles/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    getRole: (id) => request(`/api/admin/roles/${encodeURIComponent(id)}`),
    saveRole: (id, value) => request(`/api/admin/roles/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(value) }),
    accountKeys: () => request('/api/admin/account-keys'),
    saveAccountKeys: (value) => request('/api/admin/account-keys', { method: 'PUT', body: JSON.stringify(value) }),
    getTms: () => request('/api/admin/tms'),
    saveTms: (value) => request('/api/admin/tms', { method: 'PUT', body: JSON.stringify(value) }),
    getGuhwoo: () => request('/api/admin/config'),
    saveGuhwoo: (value) => request('/api/admin/config', { method: 'PUT', body: JSON.stringify(value) }),
    voices: () => request('/api/admin/voices'),
    liveAdmin: () => request('/api/admin/live'),
    previewTempLive: (value) => request('/api/admin/temp-live/preview', { method: 'POST', body: JSON.stringify(value) }),
    saveTempLive: (value) => request('/api/admin/temp-live', { method: 'POST', body: JSON.stringify(value) }),
    startLive: () => request('/api/live', { method: 'POST' }),
    stopLive: () => request('/api/live', { method: 'DELETE' }),
    unlockLives: () => request('/api/admin/live-sessions/unlock', { method: 'POST' }),
    controlLive: (value) => request('/api/live/control', { method: 'POST', body: JSON.stringify(value) }),
    roleTest: () => request('/api/admin/role-test'),
    startRoleTest: (roleId) => request('/api/admin/role-test', { method: 'POST', body: JSON.stringify({ roleId }) }),
    stopRoleTest: () => request('/api/admin/role-test', { method: 'DELETE' }),
    sendRoleTestChat: (value) => request('/api/admin/role-test/chat', { method: 'POST', body: JSON.stringify(value) }),
    loginAdmin: (username, password) => request('/api/admin/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
    logoutAdmin: () => request('/api/admin/logout', { method: 'POST' }),
    listUsers: () => request('/api/admin/users'),
    listLoginLogs: () => request('/api/admin/login-logs'),
    listActionLogs: () => request('/api/admin/action-logs'),
    listViewers: () => request('/api/admin/viewers'),
    refreshViewer: (id) => request(`/api/admin/viewers/${encodeURIComponent(id)}`),
    getStats: (from, to) => request(`/api/admin/stats?from=${encodeURIComponent(from || '')}&to=${encodeURIComponent(to || '')}`),
    createUser: (value) => request('/api/admin/users', { method: 'POST', body: JSON.stringify(value) }),
    saveUserPassword: (username, password) => request(`/api/admin/users/${encodeURIComponent(username)}`, { method: 'PUT', body: JSON.stringify({ password }) }),
    deleteUser: (username) => request(`/api/admin/users/${encodeURIComponent(username)}`, { method: 'DELETE' }),
    getAdminAccess: () => request('/api/admin/access'),
    saveAdminAccess: (allowIps) => request('/api/admin/access', { method: 'PUT', body: JSON.stringify({ allowIps }) }),
    unlockAdminIp: (ip) => request('/api/admin/access/unlock', { method: 'POST', body: JSON.stringify({ ip }) }),
  }
}
