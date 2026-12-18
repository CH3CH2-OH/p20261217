import { createRequire } from 'node:module'
import { handlePublish } from './recording.js'

const require = createRequire(import.meta.url)
const NodeMediaServer = require('node-media-server')

export async function startRelay({ rtmpPort, httpPort, storeDir, recordDir, shouldRecord = () => false, livePath = () => '' }) {
  const server = new NodeMediaServer({
    bind: '0.0.0.0',
    rtmp: { port: rtmpPort },
    http: { port: httpPort },
    webadmin: { enable: false },
    auth: { play: false, publish: false },
    store: { path: storeDir },
    record: { path: recordDir, auto: false },
  })
  await server.run()
  const deps = {
    shouldRecord,
    livePath,
    startRecord: (streamPath) => server.recordServer.startRecord(streamPath),
  }
  server.on('postPublish', (session) => {
    setImmediate(() => {
      try { handlePublish(session, deps) } catch { /* 推流结束或尚未发布时不录 */ }
    })
  })
  return {
    sync() {
      const streamPath = livePath()
      if (!streamPath) return
      if (shouldRecord()) server.recordServer.startRecord(streamPath)
      else server.recordServer.stopRecord(streamPath)
    },
  }
}
