import type { Plugin } from 'vite'
import { createSetup } from './setup.ts'

export function officeFeed(): Plugin {
  const serve = createSetup()
  return {
    name: 'local-agent-office',
    configureServer(server) {
      server.middlewares.use(serve)
      server.httpServer?.once('close', serve.close)
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve)
      server.httpServer?.once('close', serve.close)
    },
  }
}
