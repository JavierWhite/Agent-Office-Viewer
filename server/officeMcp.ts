import childProcess, { type ChildProcessByStdio } from 'node:child_process'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { object, parse, type RecordData } from './session.ts'

type ServerId = 'office-utils' | 'office_portraits'
type Worker = ChildProcessByStdio<Writable, Readable, null>
type Pending = {
  timer: NodeJS.Timeout
  resolve: (result: RecordData) => void
  reject: (error: Error) => void
}
const allowed = ['get_office_time', 'get_review_checklist']
const protocolVersion = '2025-06-18'

// Never execute a command from a project manifest, a tool label or a browser.
function launch(id: ServerId): Worker {
  const env = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}
  const opts = { env, windowsHide: true, cwd: import.meta.dirname }
  if (id === 'office-utils')
    return childProcess.spawn(process.execPath, [join(import.meta.dirname, 'officeMcpWorker.mjs')],
      { ...opts, stdio: ['pipe', 'pipe', 'ignore'] })
  throw new Error('Local MCP adapter unavailable.')
}

/** One owned stdio session. Reconnect with a new client after a failure. */
export class OfficeMcp {
  private id: ServerId
  private onDisconnect: () => void
  private worker?: Worker
  private heartbeat?: NodeJS.Timeout
  private pending = new Map<number, Pending>()
  private sequence = 0
  private ready = false
  private closed = false
  constructor(id: ServerId, onDisconnect: () => void) {
    this.id = id
    this.onDisconnect = onDisconnect
  }
  async connect(): Promise<string[]> {
    if (this.closed || this.worker) throw new Error('Start a fresh MCP session.')
    try {
      const worker = this.worker = launch(this.id)
      const lost = () => this.shutdown(true)
      worker.once('error', lost)
      worker.once('exit', lost)
      worker.stdin.on('error', lost)
      worker.stdout.on('error', lost)
      worker.stdout.once('end', lost)
      let buffer = ''
      worker.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        buffer += chunk
        const lines = buffer.split('\n')
        buffer = lines.pop()!
        if (buffer.length > 65536) return lost()
        for (const line of lines) {
          if (this.closed || line.length > 65536) return lost()
          const reply = parse(line)
          if (reply.jsonrpc !== '2.0' || typeof reply.id !== 'number') return lost()
          const task = this.pending.get(reply.id)
          if (!task || reply.error || !reply.result || typeof reply.result !== 'object') return lost()
          clearTimeout(task.timer)
          this.pending.delete(reply.id)
          task.resolve(object(reply.result))
        }
      })
      const response = await this.request('initialize', {
        protocolVersion, capabilities: {}, clientInfo: { name: 'agent-office', version: '1.0.0' },
      })
      const name = this.id === 'office-utils' ? 'office-utils' : 'office-portraits'
      if (response.protocolVersion !== protocolVersion || object(response.serverInfo).name !== name ||
          !object(response.capabilities).tools) throw new Error()
      worker.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
      const { tools } = await this.request('tools/list', {})
      const expected = this.id === 'office-utils' ? allowed : ['generate_portrait']
      if (this.closed || !Array.isArray(tools) ||
          !expected.every(tool => tools.some(item => object(item).name === tool))) throw new Error()
      this.ready = true
      // A live process may have stopped answering. Ping is never a tool call.
      this.heartbeat = setInterval(() => {
        void this.request('ping', {}).catch(() => this.shutdown(true))
      }, 15000)
      return [...expected]
    } catch {
      this.close()
      throw new Error('Local MCP handshake failed. Check the installed adapter.')
    }
  }
  async call(name: string): Promise<string> {
    // The portrait adapter can be verified, but generation always needs separate approval.
    if (this.id !== 'office-utils' || !allowed.includes(name)) throw new Error('MCP tool is not allowed.')
    if (!this.ready) throw new Error('MCP session is not connected.')
    const { content, isError } = await this.request('tools/call', { name, arguments: {} })
    const item = object(Array.isArray(content) && content[0])
    if (isError || item.type !== 'text' || typeof item.text !== 'string' || !item.text || item.text.length > 512)
      throw new Error('Invalid local MCP result.')
    return item.text
  }
  private request(method: string, params: RecordData): Promise<RecordData> {
    const worker = this.worker
    if (this.closed || !worker) return Promise.reject(new Error('MCP session is closed.'))
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.shutdown(true), 5000)
      this.pending.set(id, { resolve, reject, timer })
      worker.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }
  close() {
    this.shutdown(false)
  }
  private shutdown(unexpected: boolean) {
    if (this.closed) return
    this.closed = true
    clearInterval(this.heartbeat)
    const notify = unexpected && this.ready
    this.ready = false
    for (const { timer, reject } of this.pending.values()) {
      clearTimeout(timer)
      reject(new Error('Local MCP session interrupted or timed out.'))
    }
    this.pending.clear()
    const worker = this.worker
    this.worker = undefined
    if (worker) {
      worker.stdin.end()
      if (worker.pid && worker.exitCode === null && worker.signalCode === null) worker.kill()
    }
    if (notify) this.onDisconnect()
  }
}
