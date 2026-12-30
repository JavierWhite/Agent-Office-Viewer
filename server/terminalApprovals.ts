import { realpathSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join, posix, win32 } from 'node:path'
import type { ApprovedCommand } from '../src/types/terminal.ts'
import { sourcePaths } from './paths.ts'
import { claudeTime, object, parse, type RecordData } from './session.ts'
import { plainCommands, type Dialect } from './terminalPolicy.ts'
import { contents } from './usageLogs.ts'

// Finds risky commands the user approved in Claude Code and Codex chats on this
// computer. The logs do not record the click itself, so a command counts only
// when the chat was set to ask the user, and the command then ran successfully.
const maxAge = 90 * 86_400_000
const maxLine = 512 * 1024

type Source = ApprovedCommand['source']
interface Approval extends ApprovedCommand { key: string }
interface Log {
  win: boolean
  offset: number
  mtime: number
  asks: 'all' | 'escalated' | false
  cwd: string
  pending: Map<string, Approval[]>
  approved: Approval[]
}

// On Windows, chats use Windows paths, but the terminal and agents that run in
// Linux (WSL) use Linux paths, where drives are under /mnt.
const resolve = (folder: string, target: string, win: boolean) =>
  (win && !folder.startsWith('/') ? win32 : posix).resolve(folder, target)
function location(folder: string, win: boolean) {
  const drive = win && /^\/mnt\/([a-z])(\/.*)?$/.exec(folder)
  if (win && !drive && folder.startsWith('/')) return folder
  let path = drive ? win32.resolve(drive[1] + ':' + (drive[2] ?? '/')) : resolve(folder, '', win)
  try { path = realpathSync.native(path) } catch { /* The folder may be gone. */ }
  return win ? path.toLowerCase() : path
}
// The same absolute path names different places in Windows and in Linux.
const identity = (words: string[], folder: string, win: boolean) => JSON.stringify([location(folder, win),
  words.some(word => /(?:^|=)[\\/]/.test(word)) && folder.startsWith('/'), ...words])
const usable = (item: ReturnType<typeof plainCommands>[number]) => item.risks.length > 0 && !item.risks.includes('shell')

function approvals(text: unknown, folder: unknown, dialect: Dialect, source: Source, at: number, win: boolean): Approval[] {
  if (typeof text !== 'string' || typeof folder !== 'string' || !folder || !Number.isFinite(at)) return []
  // Agents often start with a move to the folder they work in.
  const move = /^\s*cd\s+(?:"([^"$`\\~]+)"|'([^'~]+)'|([^\s"'$`\\~;&|<>(){}*?[\]-][^\s"'$`\\;&|<>(){}*?[\]]*))\s*&&/.exec(text)
  if (move) {
    const target = move[1] ?? move[2] ?? move[3]
    // Git Bash writes C:\ as /c/.
    folder = resolve(folder, win && !folder.startsWith('/') ? target.replace(/^\/([a-z])(?=\/|$)/i, '$1:/') : target, win)
    text = text.slice(move[0].length)
  }
  return plainCommands(text as string, dialect).filter(usable).map(({ words }) => ({
    key: identity(words, folder as string, win), command: words.map(word => /^[^\s"']+$/.test(word) ? word : JSON.stringify(word)).join(' '),
    folder: folder as string, source, at,
  }))
}

function claude(log: Log, entry: RecordData) {
  // A prompt or a separate record names the permission mode. Every other mode
  // lets some of these commands run without asking.
  if (typeof entry.permissionMode === 'string') log.asks = entry.permissionMode === 'default' && 'all'
  const parts = object(entry.message).content
  if (!Array.isArray(parts)) return
  for (const part of parts.map(object)) {
    if (entry.type === 'assistant' && part.type === 'tool_use' && log.asks) {
      const dialect = part.name === 'Bash' ? 'bash' : part.name === 'PowerShell' ? 'powershell' : undefined
      if (!dialect || typeof part.id !== 'string') continue
      const found = approvals(object(part.input).command, entry.cwd, dialect, 'Claude Code', claudeTime(entry), log.win)
      if (found.length) log.pending.set(part.id, found)
    } else if (entry.type === 'user' && part.type === 'tool_result') settle(log, part.tool_use_id, part.is_error !== true)
  }
}

function settle(log: Log, id: unknown, ran: boolean) {
  const found = typeof id === 'string' && log.pending.get(id)
  if (!found) return
  log.pending.delete(id as string)
  if (ran) log.approved.push(...found)
}

function codexSucceeded(output: unknown) {
  const text = typeof output === 'string' ? output : Array.isArray(output) ? output.map(part => object(part).text ?? '').join('\n') : ''
  const older = object(parse(text).metadata)
  if ('exit_code' in older) return older.exit_code === 0
  // Only the header counts. The command writes the rest.
  return /^(?:Process exited with code|Exit code:) 0$/m.test(text.split(/^(?:Total )?output:/im)[0].replaceAll('\r', ''))
}

function codex(log: Log, entry: RecordData) {
  const data = object(entry.payload)
  if (entry.type === 'turn_context') {
    const policy = data.approval_policy
    log.cwd = typeof data.cwd === 'string' ? data.cwd : ''
    // Codex can also send its questions to a reviewing agent.
    log.asks = data.approvals_reviewer !== 'user' ? false : policy === 'untrusted' ? 'all'
      : policy === 'on-request' || policy === 'on-failure' || object(object(policy).granular).sandbox_approval === true ? 'escalated' : false
  } else if (entry.type !== 'response_item' || typeof data.call_id !== 'string') return
  else if (data.type === 'function_call_output') settle(log, data.call_id, codexSucceeded(data.output))
  else if (data.type === 'function_call' && log.asks && /^(?:exec_command|shell_command|shell)$/.test(String(data.name))) {
    const input = parse(String(data.arguments))
    if (log.asks === 'escalated' && input.sandbox_permissions !== 'require_escalated') return
    const value = input.cmd ?? input.command
    // Older versions pass the shell and its options in front of the command.
    const list = Array.isArray(value) && value.length === 3 && /^-(?:l?c|command)$/i.test(String(value[1])) ? value : undefined
    const shell = String(list?.[0] ?? input.shell ?? (log.win && !log.cwd.startsWith('/') ? 'powershell' : 'bash'))
    const dialect = /(?:pwsh|powershell)(?:\.exe)?$/i.test(shell) ? 'powershell' : /(?:ba|z|\b)sh(?:\.exe)?$/i.test(shell) ? 'bash' : undefined
    if (!dialect || !log.cwd) return
    const folder = typeof input.workdir === 'string' ? resolve(log.cwd, input.workdir, log.win) : log.cwd
    const found = approvals(list ? list[2] : value, folder, dialect, 'Codex', claudeTime(entry), log.win)
    if (found.length) log.pending.set(data.call_id, found)
  }
}

async function update(path: string, source: Source, old: Log | undefined, size: number, mtime: number, win: boolean) {
  if (old?.offset === size && old.mtime === mtime) return old
  const packed = path.endsWith('.zst')
  const log: Log = old && !packed && old.offset < size ? old
    : { win, offset: 0, mtime: 0, asks: false, cwd: '', pending: new Map(), approved: [] }
  let tail = Buffer.alloc(0)
  let skipping = false
  let pos = log.offset
  for await (const chunk of contents(path, pos, size)) {
    let start = 0
    for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
      const line = Buffer.concat([tail, chunk.subarray(start, end)])
      if (!skipping && (source === 'Codex' ? /"(?:turn_context|function_call|function_call_output)"/.test(line.toString('utf8', 0, 400))
        : line.includes('"permissionMode"') || line.includes('"tool_use"') || (log.pending.size > 0 && line.includes('"tool_result"'))))
        (source === 'Codex' ? codex : claude)(log, parse(line.toString('utf8')))
      skipping = false
      tail = Buffer.alloc(0)
      start = end + 1
      log.offset = pos + start
    }
    // Leave out very long lines, and read an unfinished last line next time.
    if (skipping || tail.length + chunk.length - start > maxLine) { skipping = true; tail = Buffer.alloc(0) }
    else tail = Buffer.concat([tail, chunk.subarray(start)])
    pos += chunk.length
  }
  if (packed) log.offset = size
  log.mtime = mtime
  return log
}

export class Approvals {
  private logs = new Map<string, Log>()
  private found = new Map<string, Approval>()
  private reading?: Promise<void>
  private readonly paths: Pick<ReturnType<typeof sourcePaths>, 'claude' | 'codex' | 'codexArchive'>
  private readonly win: boolean
  constructor(paths = sourcePaths(), platform = process.platform) {
    this.paths = paths
    this.win = platform === 'win32'
  }

  // Share one pass between callers. Later passes read only what was added.
  refresh() {
    return this.reading ??= this.read().finally(() => { this.reading = undefined })
  }
  private async read() {
    const since = Date.now() - maxAge
    const logs = new Map<string, Log>()
    const walk = async (dir: string, depth: number, source: Source) => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      const names = new Set(entries.map(entry => entry.name))
      for (const entry of entries) {
        const path = join(dir, entry.name)
        if (entry.isDirectory() && depth) await walk(path, depth - 1, source)
        const packed = entry.name.endsWith('.jsonl.zst') && !names.has(entry.name.slice(0, -4))
        if (!entry.isFile() || (!packed && !entry.name.endsWith('.jsonl'))) continue
        try {
          const { size, mtimeMs } = await stat(path)
          if (mtimeMs >= since) logs.set(path, await update(path, source, this.logs.get(path), size, mtimeMs, this.win))
        } catch { /* An unreadable chat approves nothing. */ }
      }
    }
    await walk(this.paths.claude, 9, 'Claude Code')
    await walk(this.paths.codex, 3, 'Codex')
    await walk(this.paths.codexArchive, 3, 'Codex')
    const found = new Map<string, Approval>()
    for (const item of [...logs.values()].flatMap(log => log.approved).sort((a, b) => b.at - a.at))
      if (item.at >= since && !found.has(item.key)) found.set(item.key, item)
    this.logs = logs
    this.found = found
  }

  has(text: string, dialect: Dialect, folder: string) {
    const commands = plainCommands(text, dialect)
    // An earlier command on the same line could change the folder.
    return !!folder && commands.length === 1 && usable(commands[0]) && this.found.has(identity(commands[0].words, folder, this.win))
  }
  get list(): ApprovedCommand[] {
    return [...this.found.values()].map(({ command, folder, source, at }) => ({ command, folder, source, at }))
  }
}
