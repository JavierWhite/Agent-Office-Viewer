import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { permitted } from './api.ts'
import { parse } from './session.ts'

const windowId = /^[a-f0-9-]{36}$/i
const maxWindows = 200

interface Options {
  busy: () => boolean
  stop: () => void
  grace?: number
  recheck?: number
  confirmationMs?: number
}

// Stop the server after its last browser window closes. A window counts as
// closed only when the page says so. A crash, a sleeping computer or a tab
// unloaded by the browser leaves the server running. The grace period covers
// refreshes, and active work always finishes first.
export function createOfficeWindows({ busy, stop, grace = 20_000, recheck = 5_000, confirmationMs = 30_000 }: Options) {
  const open = new Set<string>()
  const confirmations = new Map<string, { challenge: string; expires: number }>()
  const closed = new Set<string>()
  let timer: NodeJS.Timeout | undefined
  let stopping = false

  function wait(delay: number) {
    clearTimeout(timer)
    timer = setTimeout(check, delay)
  }
  function check() {
    if (stopping || open.size) return
    if (busy()) wait(recheck)
    else finish()
  }
  function finish(res?: ServerResponse) {
    if (stopping) return
    stopping = true
    clearTimeout(timer)
    confirmations.clear()
    if (!res || res.destroyed) stop()
    else res.once('close', stop)
  }
  function leave(id: string) {
    confirmations.delete(id)
    // Remember closed pages so that a late request cannot bring one back.
    closed.add(id)
    if (closed.size > maxWindows) closed.delete(closed.values().next().value!)
    if (open.delete(id) && !open.size) wait(grace)
  }

  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    if (req.url?.split('?')[0] !== '/api/window') return next()
    function send(status: number, value: object, done = false) {
      if (res.destroyed) return
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
        ...(done && { Connection: 'close' }) }).end(JSON.stringify(value))
    }
    if (!permitted(req)) return send(403, { error: 'Local requests only.' })
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      return send(405, { error: 'Expected JSON.' })
    try {
      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        body += part
        if (body.length > 256) return send(413, { error: 'Invalid window request.' })
      }
      const { action, id, previous, resume, force, confirmation } = parse(body)
      if (typeof id !== 'string' || !windowId.test(id)) return send(400, { error: 'Invalid window.' })
      if (action === 'closing') {
        leave(id)
        return send(200, {})
      }
      if (stopping) return send(409, { stopping: true })
      if (action === 'open') {
        if (typeof previous === 'string' && previous !== id && open.has(previous)) leave(previous)
        if (resume === true) closed.delete(id)
        if (!closed.has(id)) {
          if (open.size >= maxWindows && !open.has(id)) return send(409, { error: 'Too many open windows.' })
          open.add(id)
          clearTimeout(timer)
        }
        return send(200, { busy: busy() })
      }
      if (action === 'stop') {
        if (!open.has(id)) return send(403, { error: 'Window is not registered.' })
        const pending = confirmations.get(id)
        confirmations.delete(id)
        if (force === true || confirmation !== undefined) {
          if (force !== true || !pending || pending.challenge !== confirmation || pending.expires <= Date.now())
            return send(409, { error: 'Confirmation expired. Start again.' })
        } else if (busy()) {
          const challenge = randomUUID()
          confirmations.set(id, { challenge, expires: Date.now() + confirmationMs })
          return send(409, { busy: true, confirmation: challenge })
        }
        // Reserve shutdown before flushing the response. No second request can reuse it.
        finish(res)
        return send(200, { stopping: true }, true)
      }
      return send(400, { error: 'Unknown window action.' })
    } catch {
      return send(400, { error: 'Invalid window request.' })
    }
  }
  return { handle, close: () => clearTimeout(timer) }
}
