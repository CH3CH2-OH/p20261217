export async function closeQueuedSessions({ store, kind, apiKey, closeSession }) {
  for (const sessionId of [...(store.loadLiveSessions()[kind] || [])]) {
    if (await closeSession(apiKey, sessionId)) store.forgetLiveSession(kind, sessionId)
  }
}

async function stopIfLive(room) {
  if (!room || room.getState().status === 'idle') return
  await room.stop().catch(() => {})
}

export async function unlockLiveSessions({ store, room, roleTest, closeSession }) {
  await stopIfLive(room)
  await stopIfLive(roleTest)
  const account = store.loadAccount()
  await closeQueuedSessions({ store, kind: 'official', apiKey: account.apiKey, closeSession })
  await closeQueuedSessions({ store, kind: 'roleTest', apiKey: account.testApiKey || account.apiKey, closeSession })
  store.saveSchedule({ ...store.loadSchedule(), pauseCurrent: true })
  return { remaining: store.loadLiveSessions() }
}
