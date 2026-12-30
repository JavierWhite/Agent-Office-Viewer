import { createReadStream } from 'node:fs'
import { open, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createZstdDecompress } from 'node:zlib'
import { pipeline } from 'node:stream'
import { total } from '../src/engine/usage.ts'
import type { Allowance, UsageEvent } from '../src/types/usage.ts'
import { desktopSessions } from './claudeDesktop.ts'
import { claudeTime, field, object, parse, type RecordData } from './session.ts'
import { amount, safeModel, tokenFields } from './usageEvents.ts'

function epoch(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 8.64e15 ? value : undefined
}
function limits(at: number, rate: RecordData, pools: Map<string, Allowance>) {
  const id = safeModel(rate.limit_id)
  const pool = !rate.limit_id || id === 'Unknown' || id === 'codex' ? 'Codex' : id
  const tier = field(rate.plan_type)
  const plan = /^(free|go|plus|pro|team|business|enterprise|edu|unknown)$/i.test(tier) ? tier : undefined
  const credits = object(rate.credits)
  const balance = typeof credits.balance === 'string' && /^\d+(\.\d+)?$/.test(credits.balance)
    ? Number(credits.balance) : credits.balance
  for (const key of ['primary', 'secondary']) {
    const item = object(rate[key])
    const minutes = amount(item.window_minutes), used = amount(item.used_percent), reset = epoch(item.resets_at)
    if (!minutes || !reset || used === undefined) continue
    const name = pool + ':' + key
    if ((pools.get(name)?.at ?? 0) > at) continue
    pools.set(name, { pool, plan, at, minutes, remaining: Math.max(0, 100 - used), reset: reset < 1e11 ? reset * 1000 : reset,
      credits: credits.unlimited === true ? undefined : amount(balance), blocked: rate.spend_control_reached === true })
  }
}

function rawLog() {
  return {
    offset: 0, mtime: 0, thread: '', start: 0, model: 'Unknown', local: false, skipped: false,
    desktop: false, forked: false,
    records: new Map<string, UsageEvent>(), legacy: new Map<string, UsageEvent>(),
    pools: new Map<string, Allowance>(),
  }
}
type Log = ReturnType<typeof rawLog>
type Source = 'Codex' | 'Claude Code' | 'Claude Desktop' | 'Office'
// Claude repeats a message while it streams, and Claude Desktop keeps a second
// copy with partial counts. The largest count is the finished message.
function supersedes(source: Source, next: UsageEvent, prior?: UsageEvent) {
  if (!prior) return true
  const more = source === 'Codex' ? 0 : total(next) - total(prior)
  return more > 0 || (more === 0 && next.at >= prior.at)
}
function readRecord(log: Log, source: Source, line: string, offset: number, now: number) {
  const e = parse(line)
  const at = source === 'Office' ? epoch(e.at) : claudeTime(e)
  const data = object(e.payload)
  if (source === 'Codex') {
    if (e.type === 'session_meta') {
      if (log.thread) return
      log.thread = field(data.id)
      log.start = amount(data.subagent_history_start_ordinal) ?? 0
      log.desktop = /\bdesktop\b/i.test(field(data.originator))
      log.forked = !!data.forked_from_id || log.start > 0
      log.local = /^(ollama|lmstudio|llamacpp|local)$/i.test(field(data.model_provider))
      return
    }
    if (log.start && typeof e.ordinal === 'number' && e.ordinal < log.start) return
    if (log.thread && data.thread_id && log.thread !== data.thread_id) return
    if (e.type === 'turn_context') log.model = safeModel(data.model)
  }
  if (!at || at > now + 5000) return
  const key = '@' + offset
  if (source === 'Office') {
    const harness = field(e.harness)
    if (!['Codex','Claude Code','OpenCode','Ollama'].includes(harness)) return
    const t = tokenFields('codex', { input_tokens: e.input, output_tokens: e.output, cached_input_tokens: e.cached,
      cache_write_input_tokens: e.written, reasoning_output_tokens: e.reasoning })
    log.records.set(key, { at, harness, model: safeModel(e.model), ...t, local: e.local === true, cost: amount(e.cost) })
  } else if (source.startsWith('Claude') && e.type === 'assistant') {
    const m = object(e.message)
    if (m.model === '<synthetic>' || !m.usage) return
    const id = field(m.id) || field(e.requestId) || field(e.uuid) || key
    const event: UsageEvent = { at, harness: source, model: safeModel(m.model), local: false,
      desktop: source === 'Claude Desktop' || field(e.entrypoint).startsWith('claude-desktop'),
      ...tokenFields('claude', m.usage), cost: amount(e.costUSD) ?? amount(m.cost_usd) }
    if (supersedes(source, event, log.records.get(id))) log.records.set(id, event)
  } else if (source === 'Codex') {
    const base = { at, harness: source, local: log.local, desktop: log.desktop, cost: log.local ? 0 : undefined }
    if (e.type === 'token_usage_record' && data.usage) {
      const model = data.model ? safeModel(data.model) : log.model
      const id = field(data.response_id) || key
      if ((log.records.get(id)?.at ?? 0) > at) return
      const cost = base.cost ?? amount(data.cost_usd) ?? amount(object(data.usage).cost_usd)
      log.records.set(id, { ...base, model, cost, ...tokenFields('codex', data.usage) })
    }
    if (e.type === 'event_msg' && data.type === 'token_count') {
      limits(at, object(data.rate_limits), log.pools)
      const info = object(data.info)
      const cumulative = amount(object(info.total_token_usage).total_tokens)
      if (info.last_token_usage && cumulative && !log.records.size)
        log.legacy.set('#' + cumulative, { ...base, model: log.model, ...tokenFields('codex', info.last_token_usage) })
    }
  }
}

// Read appended data once per file. Cache only numerical records and opaque deduplication
// keys. Skip large payloads and retry incomplete final lines on the next refresh.
const chunkSize = 512 * 1024
export async function* contents(path: string, start: number, size: number) {
  if (path.endsWith('.zst')) {
    // Codex compresses cold sessions. Errors reach the reader through the stream.
    yield* pipeline(createReadStream(path), createZstdDecompress(), () => {}) as AsyncIterable<Buffer>
    return
  }
  const file = await open(path, 'r')
  try {
    const chunk = Buffer.allocUnsafe(chunkSize)
    for (let pos = start; pos < size;) {
      const { bytesRead } = await file.read(chunk, 0, Math.min(chunkSize, size - pos), pos)
      if (!bytesRead) break
      yield chunk.subarray(0, bytesRead)
      pos += bytesRead
    }
  } finally { await file.close() }
}
async function update(path: string, source: Source, cache: Map<string, Log>, now: number) {
  const { size, mtimeMs } = await stat(path)
  const old = cache.get(path)
  if (old?.offset === size && old.mtime === mtimeMs) return old
  const compressed = path.endsWith('.zst')
  const log = old && !compressed && old.offset < size ? old : rawLog()
  let tail = Buffer.alloc(0), skipping = false
  let pos = log.offset
  for await (const buf of contents(path, pos, size)) {
    let start = 0
    for (let end = buf.indexOf(10); end >= 0; end = buf.indexOf(10, start)) {
      if (!skipping) {
        const line = tail.length ? Buffer.concat([tail, buf.subarray(start, end)]) : buf.subarray(start, end)
        const head = line.toString('utf8', 0, 220)
        if (source === 'Office' || (source.startsWith('Claude') ? line.includes('"assistant"')
          : /"(session_meta|turn_context|token_usage_record|token_count)"/.test(head)))
          readRecord(log, source, line.toString('utf8'), pos + end, now)
      }
      skipping = false
      start = end + 1
      log.offset = pos + start
      tail = Buffer.alloc(0)
    }
    if (!skipping && start < buf.length) {
      if (tail.length + buf.length - start > chunkSize) {
        skipping = true
        if (source !== 'Codex') log.skipped = true
      } else tail = Buffer.concat([tail, buf.subarray(start)])
    }
    pos += buf.length
  }
  if (compressed) log.offset = size
  log.mtime = mtimeMs
  cache.set(path, log)
  return log
}

export function usageLogs() {
  const cache = new Map<string, Log>()
  return async (roots: readonly string[], source: Source, now: number, notes: Set<string>) => {
    const logs: Log[] = []
    const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
    async function add(path: string) {
      try {
        const log = await update(path, source, cache, now)
        if (log.skipped) notes.add(source + ' skipped oversized records.')
        logs.push(log)
      } catch (error) { if (!missing(error)) notes.add(source + ' has unreadable files.') }
    }
    async function walk(dir: string, depth: number) {
      const entries = await readdir(dir, { withFileTypes: true })
      const names = new Set(entries.map(entry => entry.name))
      for (const entry of entries) {
        const path = join(dir, entry.name)
        if (entry.isDirectory() && depth) await walk(path, depth - 1)
        if (!entry.isFile()) continue
        // Both forms exist briefly while Codex compresses or restores a session.
        const packed = source === 'Codex' && entry.name.endsWith('.jsonl.zst') && !names.has(entry.name.slice(0, -4))
        if (packed || entry.name.endsWith('.jsonl')) await add(path)
      }
    }
    try {
      if (source === 'Claude Desktop') {
        for (const session of await desktopSessions(roots))
          for (const path of [...session.transcripts, ...session.subagents, ...session.audits]) await add(path)
      }
    } catch { notes.add(source + ' unavailable.') }
    if (source !== 'Claude Desktop') for (const root of roots) {
      // Claude Code nests workflow agents several folders below their session.
      try { await walk(root, source === 'Claude Code' ? 9 : 3) }
      catch (error) { if (!missing(error)) notes.add(source + ' unavailable.') }
    }
    const events: UsageEvent[] = [], pools: Allowance[] = []
    const seen = new Map<string, UsageEvent>()
    for (const log of logs) {
      pools.push(...log.pools.values())
      // New Codex emits a per-response record before each summary, so summaries are kept
      // only until the first record. An older thread resumed in a newer app has both.
      // A fork can open with an echo of its parent's last summary. Never add that.
      const legacy = log.records.size && log.forked ? [] : log.legacy
      for (const [id, e] of [...legacy, ...log.records]) {
        if (source === 'Office' || id.startsWith('@') || id.startsWith('#')) events.push(e)
        else if (supersedes(source, e, seen.get(id))) seen.set(id, e)
      }
    }
    for (const e of seen.values()) events.push(e)
    return { events, pools }
  }
}
