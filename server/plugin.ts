import type { Plugin } from 'vite'
import { createApi } from './api.ts'

export function officeFeed(): Plugin {
  const serve = createApi()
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
