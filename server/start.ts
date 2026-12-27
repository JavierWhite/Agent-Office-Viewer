import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { readWebModel } from './webModel.ts'
import { createApi } from './api.ts'
import { readFeed } from './feed.ts'

const dist = join(import.meta.dirname, '..', 'dist')
const api = createApi()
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
  void api(req, res, async () => {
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
  })
})
server.once('close', api.close)
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') process.exit(0)
  throw err
})
const port = Number(process.env.AGENT_OFFICE_PORT || 5180)
server.listen(port, '127.0.0.1', () => {
  // Start saved local grants and idle monitoring even before the first tab connects.
  api.start()
  console.log('Agent Office is listening at http://127.0.0.1:' + port)
  // Keep native session metadata warm even when the browser is closed.
  const monitor = async () => {
    try {
      await readFeed('day')
    } finally {
      setTimeout(monitor, 10000).unref()
    }
  }
  void monitor()
})
