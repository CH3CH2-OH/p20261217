export function handlePublish(session, { shouldRecord, livePath, startRecord }) {
  const streamPath = session?.streamPath
  if (!streamPath || streamPath !== livePath()) return { recorded: false }
  if (!shouldRecord()) return { recorded: false }
  const result = startRecord(streamPath)
  return { recorded: result?.ok === true }
}
