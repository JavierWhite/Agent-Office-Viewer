import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { periods, type ModelUsage, type Tokens, type UsageEvent, type UsageReport, type Allowance } from '../src/types/usage.ts'
import { keyOf, total } from '../src/engine/usage.ts'
import { sourcePaths } from './paths.ts'
import { field, object, parse } from './session.ts'
import { amount, safeModel, tokenFields, usageDirectory, type UsageScope } from './usageEvents.ts'
import { usageLogs } from './usageLogs.ts'

const hour = 3600000
type RecordWithStart = UsageEvent & { start?: number }

function openCode(path: string, now: number, notes: Set<string>) {
  const events: RecordWithStart[] = []
  if (!existsSync(path)) return events
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const since = now - periods.month * hour
    const v2 = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='session_v2'").get()
    if (v2) {
      const rows = db.prepare(`SELECT model, cost, time_created, time_updated, tokens_input, tokens_output,
        tokens_reasoning, tokens_cache_read, tokens_cache_write FROM session_v2 WHERE time_updated>=?`).iterate(since)
      for (const r of rows) {
        const model = parse(String(r.model))
        const local = /^(ollama|lmstudio|local|llamacpp)$/i.test(field(model.providerID))
        const usage = tokenFields('open', { input: r.tokens_input, output: r.tokens_output,
          reasoning: r.tokens_reasoning, cache: { read: r.tokens_cache_read, write: r.tokens_cache_write } })
        events.push({ ...usage, model: safeModel(model.id ?? model.modelID), local, harness: 'OpenCode',
          at: Number(r.time_updated), start: Number(r.time_created), cost: local ? 0 : amount(r.cost) })
      }
      if (events.some(total)) notes.add('OpenCode v2 counts whole sessions started within each period, grouped by the last model.')
    } else {
      for (const row of db.prepare('SELECT data, time_created FROM message WHERE time_created>=?').iterate(since)) {
        const message = parse(String(row.data))
        if (message.role !== 'assistant') continue
        const model = object(message.model)
        const local = /^(ollama|lmstudio|local|llamacpp)$/i.test(field(message.providerID ?? model.providerID))
        events.push({ ...tokenFields('open', message.tokens), model: safeModel(message.modelID ?? model.modelID),
          local, harness: 'OpenCode', at: Number(row.time_created), cost: local ? 0 : amount(message.cost) })
      }
    }
    return events
  } finally { db.close() }
}

function zero(): Tokens {
  return { input: 0, cached: 0, written: 0, output: 0, reasoning: 0 }
}
function add(t: Tokens, event: Tokens) {
  t.input += event.input
  t.output += event.output
  t.cached += event.cached
  t.written += event.written
  t.reasoning += event.reasoning
}
function group(events: RecordWithStart[], now: number, hours: number) {
  const rows = new Map<string, ModelUsage>()
  for (const event of events) {
    if (!total(event) || (event.start ?? event.at) < now - hours * hour || event.at > now + 5000) continue
    const id = keyOf(event)
    const row = rows.get(id) ?? { model: event.model, harness: event.harness, local: event.local, ...zero(),
      unpriced: zero(), cost: 0, priced: 0, desktop: 0, records: 0, last: 0 }
    add(row, event)
    row.last = Math.max(row.last, event.at)
    row.records++
    if (event.desktop) row.desktop += total(event)
    if (event.cost === undefined) add(row.unpriced, event)
    else { row.cost += event.cost; row.priced++ }
    rows.set(id, row)
  }
  return [...rows.values()].sort((a, b) => total(b) - total(a))
}
export function usageReader(paths = sourcePaths(), dir = usageDirectory(), scope?: UsageScope) {
  const logs = usageLogs()
  async function snapshot(now: number): Promise<UsageReport> {
    const notes = new Set<string>()
    const codex = await logs([paths.codex, paths.codexArchive], 'Codex', now, notes)
    const claude = await logs([paths.claude], 'Claude Code', now, notes)
    const desktop = await logs(paths.claudeDesktop, 'Claude Desktop', now, notes)
    const office = scope && !scope.persist ? scope : await logs([dir], 'Office', now, notes)
    const events: RecordWithStart[] = [...codex.events, ...claude.events, ...desktop.events, ...office.events]
    try {
      for (const e of openCode(paths.opencode, now, notes)) events.push(e)
    } catch { notes.add('OpenCode usage unavailable.') }
    const latest = new Map<string, Allowance>()
    for (const pool of codex.pools) {
      const id = pool.pool + ':' + pool.minutes
      if ((latest.get(id)?.at ?? 0) < pool.at) latest.set(id, pool)
    }
    const visible = scope && !scope.persist
      ? events.filter(event => (event.start ?? event.at) >= scope.started)
      : events
    if (scope && !scope.persist)
      notes.add('Session only. Usage before this office session is excluded. Provider allowances are separate.')
    return { at: now, notes: [...notes], allowances: [...latest.values()].sort((a,b) => b.at - a.at),
      periods: { hour: group(visible, now, 1), day: group(visible, now, 24),
        week: group(visible, now, 168), month: group(visible, now, 720) } }
  }
  let inflight: Promise<UsageReport> | undefined
  return (now = Date.now()) => {
    inflight ??= snapshot(now).finally(() => { inflight = undefined })
    return inflight
  }
}
