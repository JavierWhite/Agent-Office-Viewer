import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { once } from 'node:events'
import type { ServerResponse } from 'node:http'
import { createServer, type Server, type Socket } from 'node:net'
import { delimiter, isAbsolute, join } from 'node:path'
import type { IPty } from '@lydell/node-pty'
import {
  terminalRisks, type TerminalEvent, type TerminalMode, type TerminalRisk, type TerminalSession, type TerminalSettings,
} from '../src/types/terminal.ts'
import { projectRoot } from './projectFiles.ts'
import { LocalTaskError } from './runner.ts'
import type { RecordData } from './session.ts'
import { Approvals } from './terminalApprovals.ts'
import { bashHook, powershellHook } from './terminalHooks.ts'
import { risks, type Dialect } from './terminalPolicy.ts'

const maxSessions = 8
const maxReplay = 200_000
const startupLimit = 45_000
// The shell gives up on an answer after five seconds.
const historyLimit = 3500
const win = process.platform === 'win32'

export interface Shell { file: string; args?: string[]; env?: Record<string, string>; dialect: Dialect; name: string }

function onPath(name: string) {
  return (process.env.PATH ?? '').split(delimiter).filter(dir => isAbsolute(dir))
    .map(dir => join(dir, name)).find(file => existsSync(file))
}

// Pick the default Linux distribution from `wsl --list --verbose`. Docker's
// own distributions have no shell for people.
export function defaultDistribution(list: string) {
  const found = list.split(/\r?\n/).slice(1).map(line => /^\s*(\*?)\s*(\S.*?)\s{2,}/.exec(line))
    .filter(match => match && !/^docker-desktop/i.test(match[2]))
  return (found.find(match => match![1]) ?? found[0])?.[2]
}

async function findLinux(): Promise<Shell | undefined> {
  const file = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wsl.exe')
  const list = await new Promise<string>(resolve => execFile(file, ['--list', '--verbose'], {
    env: { ...process.env, WSL_UTF8: '1' }, timeout: 10_000, windowsHide: true,
  }, (error, output) => resolve(error ? '' : output)))
  const name = defaultDistribution(list)
  if (!name) return
  return {
    file, dialect: 'bash', name,
    // The login shell sets the usual PATH. An empty IFS keeps the path in one piece.
    args: ['--distribution', name, '--exec', 'bash', '-lc', 'IFS=; exec bash --rcfile $AGENT_OFFICE_HOOK -i'],
    env: {
      // Linux may have a network of its own, so the hook can also ask through this program.
      AGENT_OFFICE_RELAY: process.execPath,
      // WSL passes on only the variables named here. /p translates a path.
      WSLENV: [process.env.WSLENV, 'AGENT_OFFICE_HOOK/p', 'AGENT_OFFICE_RELAY/p', 'AGENT_OFFICE_GUARD', 'TERM', 'COLORTERM', 'TERM_PROGRAM']
        .filter(Boolean).join(':'),
    },
  }
}

export async function findShell(): Promise<Shell> {
  if (win) {
    const linux = await findLinux()
    if (linux) return linux
    const file = onPath('pwsh.exe') ??
      join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    return { file, dialect: 'powershell', name: 'PowerShell (Linux is not installed)' }
  }
  const file = ['/bin/bash', '/usr/bin/bash'].find(path => existsSync(path)) ?? onPath('bash')
  if (!file) throw new LocalTaskError('The terminal needs bash. Install it and try again.')
  return { file, dialect: 'bash', name: 'bash' }
}

// Blocked kinds of command, chosen in Settings and shared by every terminal.
// A missing or damaged file blocks all of them and ignores chat history.
class Permissions {
  private readonly file?: string
  allow: TerminalRisk[] = []
  mode: TerminalMode = 'default'
  constructor(directory?: string) {
    if (!directory) return
    this.file = join(directory, 'terminal.json')
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8'))
      const allow = this.read(saved.allow)
      // Earlier versions saved no mode.
      this.mode = this.readMode(saved.mode ?? 'default')
      this.allow = allow
    } catch { /* Keep everything blocked. */ }
  }
  private read(value: unknown) {
    if (!Array.isArray(value) || value.some(id => !terminalRisks.some(risk => risk.id === id)))
      throw new LocalTaskError('Choose terminal commands from the list.')
    return terminalRisks.map(risk => risk.id).filter(id => value.includes(id))
  }
  private readMode(value: unknown): TerminalMode {
    if (value !== 'default' && value !== 'history') throw new LocalTaskError('Choose terminal rules from the list.')
    return value
  }
  change(data: RecordData) {
    const allow = data.allow === undefined ? this.allow : this.read(data.allow)
    const mode = data.mode === undefined ? this.mode : this.readMode(data.mode)
    if (this.file) {
      const tmp = this.file + '.' + randomUUID() + '.tmp'
      try {
        mkdirSync(join(this.file, '..'), { recursive: true })
        writeFileSync(tmp, JSON.stringify({ allow, mode }), { mode: 0o600, flag: 'wx' })
        renameSync(tmp, this.file)
      } catch {
        try { unlinkSync(tmp) } catch { /* the temporary file may not exist */ }
        throw new LocalTaskError('Could not save terminal options. Check local office storage.')
      }
    }
    this.allow = allow
    this.mode = mode
  }
}

export function refusal(text: string, dialect: Dialect, allow: TerminalRisk[]) {
  const blocked = risks(text, dialect).filter(risk => !allow.includes(risk))
  if (!blocked.length) return ''
  const labels = terminalRisks.filter(risk => blocked.includes(risk.id)).map(risk => '"' + risk.label + '"')
  return 'Blocked by Agent Office. To run this, turn on ' + labels.join(' and ') + ' in Settings > Terminal.'
}

interface Session extends TerminalSession {
  path: string
  key: string
  dialect: Dialect
  pty: IPty
  replay: string
  viewed: boolean
  ready: boolean
  paused: boolean
  viewers: Set<ServerResponse>
  startup: NodeJS.Timeout
}

const dimension = (value: unknown, low: number, high: number, fallback: number) =>
  typeof value === 'number' && Number.isInteger(value) ? Math.min(high, Math.max(low, value)) : fallback

// Real shells, one per project folder, shared by every window of this office.
// Each shell asks this process before it runs a typed command.
export class Terminals {
  private readonly sessions = new Map<string, Session>()
  private readonly permissions: Permissions
  private readonly shell: () => Shell | Promise<Shell>
  private readonly approvals: Approvals
  private guard?: Promise<{ server: Server; port: number }>
  private closed = false

  constructor(directory?: string, shell: () => Shell | Promise<Shell> = findShell, approvals = new Approvals()) {
    this.permissions = new Permissions(directory)
    this.shell = shell
    this.approvals = approvals
  }

  get settings(): TerminalSettings { return { allow: this.permissions.allow, mode: this.permissions.mode } }

  private async answer(command: string, folder: string, dialect: Dialect) {
    const reason = refusal(command, dialect, this.permissions.allow)
    if (!reason || this.permissions.mode !== 'history') return reason
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<boolean>(resolve => { timer = setTimeout(resolve, historyLimit, true) })
    const waiting = await Promise.race([this.approvals.refresh().then(() => false, () => false), late])
    clearTimeout(timer)
    // The rules may have changed in the meantime.
    if (this.permissions.mode === 'history' && this.approvals.has(command, dialect, folder)) return ''
    return refusal(command, dialect, this.permissions.allow) &&
      reason + (waiting ? ' Your chat history is still being read, so you can also try again in a moment.' : '')
  }

  // The shell sends its key, the command and the current folder, each ending in
  // a zero byte. An empty answer allows the command. Anything else is the reason it is blocked.
  private listen() {
    return this.guard ??= (async () => {
      const server = createServer((socket: Socket) => {
        let request = ''
        socket.setEncoding('utf8').setTimeout(5000, () => socket.destroy())
        socket.on('error', () => socket.destroy())
        socket.on('data', chunk => {
          request += chunk
          if (request.length > 1_000_000) { socket.destroy(); return }
          const [key, command, folder, end] = request.split('\0')
          if (end === undefined) return
          const session = [...this.sessions.values()].find(item => item.key === key)
          if (!session) { socket.destroy(); return }
          if (!session.ready) {
            session.ready = true
            clearTimeout(session.startup)
          }
          void this.answer(command, folder, session.dialect).then(reason => socket.end(reason + '\0'), () => socket.destroy())
        })
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      server.unref()
      const address = server.address()
      if (!address || typeof address === 'string') throw Error('Guard unavailable.')
      return { server, port: address.port }
    })()
  }

  async open(data: RecordData, privateDir: string): Promise<TerminalSession> {
    const path = projectRoot(data.path, privateDir)
    // Start reading early, so the first check does not have to wait.
    if (this.permissions.mode === 'history') void this.approvals.refresh().catch(() => {})
    const running = () => [...this.sessions.values()].find(session => session.path === path)
    const existing = running()
    if (existing) return { id: existing.id, shell: existing.shell }
    const { file, args, env, dialect, name } = await this.shell()
    let spawn: typeof import('@lydell/node-pty').spawn
    let port: number
    try {
      ({ spawn } = (await import('@lydell/node-pty')).default)
      ;({ port } = await this.listen())
    } catch {
      this.guard = undefined
      throw new LocalTaskError('The terminal is not available on this computer. Reinstall Agent Office or its dependencies.')
    }
    // Another window may have opened the same folder in the meantime.
    const other = running()
    if (other) return { id: other.id, shell: other.shell }
    if (this.closed) throw new LocalTaskError('The local server is shutting down.')
    if (this.sessions.size >= maxSessions)
      throw new LocalTaskError('Close a terminal in another project first. Up to ' + maxSessions + ' can run at once.')
    const id = randomUUID()
    const key = randomUUID()
    const hook = dialect === 'bash' ? bashHook : powershellHook
    // A file keeps the hook off the command line. PowerShell reads it as text,
    // so the computer's script execution policy stays as it is.
    const scratch = join(privateDir, 'terminal')
    const script = join(scratch, id + '.txt')
    let pty: IPty
    try {
      mkdirSync(scratch, { recursive: true })
      writeFileSync(script, hook, { mode: 0o600, flag: 'wx' })
      pty = spawn(file, args ?? (dialect === 'bash' ? ['--rcfile', script, '-i'] : [
        '-NoLogo', '-NoExit', '-Command',
        '. ([scriptblock]::Create([IO.File]::ReadAllText($env:AGENT_OFFICE_HOOK)))',
      ]), {
        name: 'xterm-256color', cwd: path,
        cols: dimension(data.cols, 20, 500, 100), rows: dimension(data.rows, 5, 200, 28),
        env: {
          ...process.env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Agent-Office',
          AGENT_OFFICE_HOOK: script, AGENT_OFFICE_GUARD: port + ' ' + key, ...env,
        },
      })
    } catch {
      rmSync(script, { force: true })
      throw new LocalTaskError('Could not start ' + name + ' in this folder.')
    }
    const session: Session = {
      id, key, path, dialect, pty, shell: name, replay: '', viewed: false, ready: false, paused: false, viewers: new Set(),
      // Never accept input in a shell that did not load the command check.
      startup: setTimeout(() => this.end(session, -1,
        name + ' did not finish loading its profile, so commands could not be checked. Check your shell startup files.'),
      startupLimit).unref(),
    }
    this.sessions.set(id, session)
    pty.onData(output => {
      session.replay += output
      if (session.replay.length > maxReplay * 1.5) {
        const cut = session.replay.slice(-maxReplay)
        session.replay = cut.slice(cut.indexOf('\n') + 1)
      }
      this.send(session, { output })
    })
    pty.onExit(({ exitCode }) => {
      rmSync(script, { force: true })
      this.end(session, exitCode, session.ready ? undefined :
        name + ' closed before its command check loaded. Check your shell startup files.')
    })
    return { id, shell: name }
  }

  private send(session: Session, event: TerminalEvent) {
    for (const res of session.viewers) if (!res.destroyed) res.write(JSON.stringify(event) + '\n')
    this.flow(session)
  }

  // Slow the program down when a window cannot keep up with its output.
  private flow(session: Session) {
    const pause = [...session.viewers].some(res => !res.destroyed && res.writableNeedDrain)
    if (pause === session.paused || !this.sessions.has(session.id)) return
    session.paused = pause
    if (pause) session.pty.pause()
    else session.pty.resume()
  }

  private end(session: Session, exit: number, reason?: string) {
    if (!this.sessions.delete(session.id)) return
    clearTimeout(session.startup)
    this.send(session, { exit, reason })
    for (const res of session.viewers) res.end()
    this.stop(session.pty)
  }

  private stop(pty: IPty) {
    try { pty.kill() } catch { /* The shell has already ended. */ }
  }

  private find(id: unknown) {
    const session = typeof id === 'string' ? this.sessions.get(id) : undefined
    if (!session) throw new LocalTaskError('This terminal has ended. Start a new one.')
    return session
  }

  stream(id: unknown, res: ServerResponse) {
    const session = this.find(id)
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' })
    const first: TerminalEvent = { replay: session.replay, fresh: !session.viewed }
    session.viewed = true
    session.viewers.add(res)
    res.once('close', () => {
      session.viewers.delete(res)
      this.flow(session)
    })
    res.on('drain', () => this.flow(session))
    res.write(JSON.stringify(first) + '\n')
  }

  async act(data: RecordData, privateDir: string): Promise<object> {
    switch (data.action) {
      case 'settings': return this.settings
      case 'configure':
        this.permissions.change(data)
        return this.settings
      case 'approved':
        await this.approvals.refresh()
        return { commands: this.approvals.list }
      case 'open': return this.open(data, privateDir)
      case 'input': {
        const session = this.find(data.id)
        if (typeof data.data !== 'string') throw new LocalTaskError('Invalid terminal input.')
        if (!session.ready) return { ready: false }
        session.pty.write(data.data)
        return { ready: true }
      }
      case 'resize': {
        const { pty } = this.find(data.id)
        const cols = dimension(data.cols, 20, 500, pty.cols)
        const rows = dimension(data.rows, 5, 200, pty.rows)
        if (cols !== pty.cols || rows !== pty.rows) pty.resize(cols, rows)
        return {}
      }
      case 'close':
        this.end(this.find(data.id), 0)
        return {}
    }
    throw new LocalTaskError('Unknown terminal action.')
  }

  close() {
    this.closed = true
    for (const session of [...this.sessions.values()]) this.end(session, 0)
    void this.guard?.then(({ server }) => server.close()).catch(() => {})
  }
}
