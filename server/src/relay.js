import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const NodeMediaServer = require('node-media-server')

export function startRelay({ rtmpPort, httpPort, storeDir }) {
  const server = new NodeMediaServer({
    bind: '0.0.0.0',
    rtmp: { port: rtmpPort },
    http: { port: httpPort },
    webadmin: { enable: false },
    auth: { play: false, publish: false },
    store: { path: storeDir },
  })
  server.run()
  return server
}
