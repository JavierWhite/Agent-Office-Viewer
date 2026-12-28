import { constants, readFileSync } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { delimiter, isAbsolute, join } from 'node:path'
import { createApi, permitted } from './api.ts'
import { availableModels } from './runner.ts'
import { parse } from './session.ts'

const version: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
const repository = 'https://api.github.com/repositories/1513471866'
const commands = [
  ['Codex', 'codex'], ['Claude Code', 'claude'], ['OpenCode', 'opencode'], ['Git', 'git'], ['Ollama', 'ollama'],
] as const

// Check only the exact executable names the adapters can run. Never execute
// a discovered binary, traverse directories or send its path to the browser.
export async function detectTools(path: string, probe = availableModels) {
  const folders = [...new Set(path.split(delimiter).map(s => s.replace(/^"(.+)"$/, '$1'))
    .filter(s => isAbsolute(s) && !/^[\\/]{2}/.test(s)))]
  const tools = await Promise.all(commands.map(async ([name, command]) => {
    for (const folder of folders) {
      const file = join(folder, command + (process.platform === 'win32' ? '.exe' : ''))
      try {
        if (!(await stat(file)).isFile()) continue
        await access(file, constants.X_OK)
        return { name, available: true }
      } catch { /* Skip missing or inaccessible commands. */ }
    }
    return { name, available: false }
  }))
  const models = await probe().catch(() => undefined)
  return { tools, ollama: models !== undefined, models: models ?? [] }
}

// The GitHub repository ID is stable across owner renames. Check only
// the latest public stable release, never download or execute its assets.
export async function checkRelease(request = fetch) {
  const response = await request(repository + '/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' },
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5500),
  })
  if (!response.ok) throw Error()
  const release = await response.json()
  const tag = release?.tag_name
  const url = release?.html_url
  if (release?.draft !== false || release.prerelease !== false || typeof tag !== 'string' ||
      !/^v(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){2}$/.test(tag) ||
      typeof url !== 'string' || !/^https:\/\/github\.com\/[A-Za-z0-9-]+\/Agent-Office-Viewer\/releases\/tag\/v[\d.]+$/.test(url) ||
      !url.endsWith('/' + tag)) throw Error()
  const latest = tag.slice(1)
  const current = version.split('.').map(Number)
  const numbers = latest.split('.').map(Number)
  const index = numbers.findIndex((part, i) => part !== current[i])
  return { version, latest, available: index !== -1 && numbers[index] > current[index], url }
}

export function createSetup(factory = createApi, detect = detectTools, updates = checkRelease) {
  // Lazily initialize saved preferences, monitoring grants and live data.
  // A demo-only server must not even construct the real office.
  let live: ReturnType<typeof createApi> | undefined
  async function serve(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const route = req.url?.split('?')[0] ?? ''
    if (!route.startsWith('/api/')) return next()
    if (route !== '/api/setup' && live) return live(req, res, next)
    function send(status: number, value: unknown) {
      if (!res.destroyed) res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify(value))
    }
    if (!permitted(req)) return send(403, { error: 'Local requests only.' })
    if (route !== '/api/setup') return send(403, { error: 'Connect to Live mode first.' })
    if (req.method === 'GET') return send(200, { version })
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      return send(405, { error: 'Expected JSON.' })
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        body += part
        if (body.length > 256) return send(413, { error: 'Invalid setup request.' })
      }
      const data = parse(body)
      if (Object.keys(data).length === 1) {
        if (data.action === 'detect') return send(200, await detect(process.env.PATH ?? ''))
        if (data.action === 'updates') {
          try { return send(200, await updates()) } catch {
            return send(503, { error: 'Could not verify a public release on GitHub. Try again later.' })
          }
        }
        if (data.action === 'connect') {
          live ??= factory()
          return send(200, { connected: true })
        }
      }
      return send(400, { error: 'Unknown setup action.' })
    } catch {
      return send(503, { error: 'Could not complete setup. Try again or choose Demo.' })
    }
  }
  return Object.assign(serve, { busy: () => live?.busy() ?? false, close: () => live?.close() })
}
