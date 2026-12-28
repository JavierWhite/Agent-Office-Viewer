import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { readWebModel } from './webModel.ts'
import { createSetup } from './setup.ts'
import { createOfficeWindows } from './officeWindows.ts'
import { handleSignals, helpersActive } from './shutdown.ts'

const dist = join(import.meta.dirname, '..', 'dist')
const api = createSetup()
const shutdown = handleSignals(api.close)
const windows = createOfficeWindows({
  busy: () => api.busy() || helpersActive(),
  stop: () => shutdown(0),
})
const types: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.html': 'text/html; charset=utf-8',
}
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  // Three.js ImageBitmapLoader fetches embedded GLB textures from local Blob URLs.
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; connect-src 'self' blob:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  )
  void windows.handle(req, res, () => void api(req, res, async () => {
    const route = req.url?.split('?')[0] ?? '/'
    const file = /^\/assets\/[\w.-]+\.(js|css|woff2|mp3|glb|png)$/.test(route) ? route : '/index.html'
    try {
      if (file.endsWith('.glb')) {
        const model = await readWebModel(join(dist, file), req.headers['accept-encoding'])
        res.setHeader('Vary', 'Accept-Encoding')
        res.setHeader('Cache-Control', 'private, max-age=31536000, immutable')
        if (model.gzip) res.setHeader('Content-Encoding', 'gzip')
        res.writeHead(200, { 'Content-Type': types['.glb'], 'Content-Length': model.data.length }).end(model.data)
        return
      }
      const data = await readFile(join(dist, file))
      res.writeHead(200, { 'Content-Type': types[extname(file)] }).end(data)
    } catch {
      res.writeHead(404).end()
    }
  }))
})
server.once('close', api.close)
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error('Port ' + port + ' is busy. Close the other instance or choose a different AGENT_OFFICE_PORT.')
    process.exit(1)
  }
  throw err
})
const port = Number(process.env.AGENT_OFFICE_PORT || 5180)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('AGENT_OFFICE_PORT must be a port number from 1 to 65535.')
  process.exit(1)
}
server.listen(port, '127.0.0.1', () => {
  console.log('Agent Office is listening at http://127.0.0.1:' + port)
})
