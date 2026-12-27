import { open, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { Agent, RuntimeStatus } from '../src/types/agent.ts'
import { snapshotLimits, sourceNames, type NativeSource, type SessionHistory, type FeedSource, type Feed, type Range, type Source } from '../src/types/feed.ts'
import { sourcePaths } from './paths.ts'
import { activeWindow, observedAgent, parse, transcript } from './session.ts'
import { openCodeAgents } from './opencode.ts'
import { snapshot } from './snapshots.ts'
import { nativeFreshMs } from '../src/engine/workflow.ts'

interface FileInfo {
  path: string
  time: number
  size: number
}
const hour = 3600000
const hours = { hour: 1, day: 24, week: 168, month: 720 }
const maxBytes = 256 * 1024
const codexTail = 1024 * 1024
// Log rotation can remove a single file or dated subdirectory between
// readdir, stat and open. Don't discard the other sessions in that source.
async function ifPresent<T>(read: () => Promise<T>) {
  try { return await read() } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

async function collectPaths(root: string, extension: string, depth: number, paths: string[]) {
  for (const item of await readdir(root, { withFileTypes: true })) {
    const path = join(root, item.name)
    if (item.isDirectory() && depth > 0) await ifPresent(() => collectPaths(path, extension, depth - 1, paths))
    if (item.isFile() && item.name.endsWith(extension)) paths.push(path)
  }
}
async function filesIn(root: string, extension: string, depth = 0, now?: number) {
  const paths: string[] = [], files: FileInfo[] = []
  await collectPaths(root, extension, depth, paths)
  // Bound open handles. Preserve enumeration order on identical timestamps.
  for (let i = 0; i < paths.length; i += 16) {
    const part = await Promise.all(paths.slice(i, i + 16).map(path => ifPresent(async () => {
      const info = await stat(path)
      const file = { path, time: info.mtimeMs, size: info.size }
      if (now !== undefined) file.time = await lastActivity(file, now)
      return file
    })))
    for (const entry of part) if (entry) files.push(entry)
  }
  return files
}
// Both ends are bounded. Large tool results and partial JSONL lines can be skipped.
async function readFileParts(file: FileInfo, harness?: 'Codex' | 'Claude Code') {
  const handle = await open(file.path, 'r')
  try {
    async function read(position: number, length: number) {
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, position)
      return buffer.toString('utf8', 0, bytesRead)
    }
    if (file.size <= maxBytes) return await read(0, file.size)
    if (!harness) throw new Error('Snapshot exceeds size limit')
    // A single completed Codex tool result often exceeds 256 KiB. Do not
    // double-count events where the head and tail windows overlap.
    const limit = harness === 'Codex' ? codexTail : maxBytes
    if (file.size <= limit + 65536) return await read(0, file.size)
    let head = await read(0, 65536)
    head = head.slice(0, head.lastIndexOf('\n') + 1)
    if (harness === 'Codex') {
      // A terminal event could have fallen into the gap. Keep only metadata
      // from the head instead of resurrecting an earlier turn's active state.
      head = head.split('\n').filter(line => parse(line).type === 'session_meta').join('\n') + '\n'
    }
    const tail = await read(file.size - limit, limit)
    const first = tail.indexOf('\n')
    return head + (first < 0 ? '' : tail.slice(first + 1))
  } finally {
    await handle.close()
  }
}
// Windows can keep last-write times frozen until the writer closes a session.
// Cache the newest event time by file size as well as mtime so a resumed thread
// stays visible even when the rollout was created before the history window.
const activityTimes = new Map<string, { size: number; mtime: number; time: number }>()
async function lastActivity(file: FileInfo, now: number) {
  const known = activityTimes.get(file.path)
  if (known && known.size === file.size && known.mtime === file.time) return known.time
  let time = file.time
  if (known && known.size < file.size) time = Math.max(time, known.time)
  if (file.time < now - 5000) {
    const handle = await open(file.path, 'r')
    try {
      for (const limit of [8192, codexTail]) {
        const size = Math.min(file.size, limit)
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(size), 0, size, file.size - size)
        const lines = buffer.toString('utf8', 0, bytesRead).split('\n')
        if (size < file.size) lines.shift()
        let found = false
        for (const line of lines.reverse()) {
          const value = parse(line).timestamp
          if (typeof value !== 'string') continue
          const timestamp = Date.parse(value)
          if (!Number.isFinite(timestamp) || timestamp > now + 5000) continue
          time = Math.max(time, timestamp)
          found = true
          break
        }
        if (found || size === file.size) break
      }
    } finally {
      await handle.close()
    }
  }
  activityTimes.set(file.path, { size: file.size, mtime: file.time, time })
  return time
}
const cache = new Map<string, { time: number; size: number; agent: Agent }>()
async function sessions(harness: 'Codex' | 'Claude Code', root: string, since: number, now: number, source: Source, deep: boolean) {
  const all = await filesIn(root, '.jsonl', harness === 'Codex' ? 3 : 9, now)
  const limit = deep ? snapshotLimits[harness] : harness === 'Codex' ? 96 : 24
  const files = all
    .filter((f) => f.time >= since)
    .sort((a, b) => b.time - a.time)
  const agents: Agent[] = []
  for (const file of files.slice(0, limit)) {
    const prior = cache.get(file.path)
    if (prior && prior.time === file.time && prior.size === file.size) {
      agents.push(prior.agent)
      continue
    }
    const text = await ifPresent(() => readFileParts(file, harness))
    if (text === undefined) continue
    const lines = text.split('\n')
    const stem = basename(file.path, '.jsonl')
    const parent =
      basename(dirname(file.path)) === 'subagents' ? basename(dirname(dirname(file.path))) : undefined
    const id = harness === 'Codex' ? stem.match(/[a-f\d-]{36}$/i)?.[0] || stem
      : parent ? stem.replace(/^agent-/, '') : stem
    const agent = transcript(harness, lines, id, file.time, now, parent?.replace(/^agent-/, ''))
    // A wider, one-off read must not evict the live poll's working set.
    if (!deep) {
      if (cache.size > 160) cache.clear()
      cache.set(file.path, { time: file.time, size: file.size, agent })
    }
    agents.push(agent)
  }
  // Older files can still contain active sessions. Disclose the sample even
  // when every observation in the selected files has already finished.
  if (files.length > limit) source.coverage = `newest ${limit} files only`
  return agents
}

// A completed turn can appear in one copy while another still reports work.
// Resolve ties conservatively, before applying the active-only range filter.
const priority: Record<RuntimeStatus, number> = {
  unknown: 0, stale: 1, queued: 2, starting: 3, running: 4, waiting: 5, completed: 6, cancelled: 7, failed: 8,
}
function latest(a: Agent, b: Agent) {
  const rank = priority[b.runtimeStatus ?? 'unknown'] - priority[a.runtimeStatus ?? 'unknown']
  const sameTask = a.runtimeTask && a.runtimeTask === b.runtimeTask
  const terminal = (agent: Agent) => priority[agent.runtimeStatus ?? 'unknown'] >= priority.completed
  const order = sameTask && rank && (terminal(a) || terminal(b)) ? rank :
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || rank
  const [newer, older] = order > 0 ? [b, a] : [a, b]
  if (newer.harness !== older.harness) return newer
  const fallback = (agent: Agent) => agent.name === agent.harness + (agent.parentAgentId ? ' subagent' : ' session')
  return {
    ...newer,
    name: fallback(newer) && !fallback(older) ? older.name : newer.name,
    parentAgentId: newer.parentAgentId || older.parentAgentId,
  }
}

// Share concurrent reads only. Never cache a terminal event or an idle
// snapshot into the next poll, or combine different source selections.
const pending = new Map<string, { started: number; request: Promise<Feed> }>()
export function readFeed(range: Range, paths = sourcePaths(), now?: number,
  enabled: readonly FeedSource[] = sourceNames): Promise<Feed> {
  const key = JSON.stringify([range, paths, now, enabled])
  const previous = pending.get(key)
  const started = Date.now()
  if (previous && started - previous.started < nativeFreshMs) return previous.request
  const request = scan(range, paths, now ?? started, enabled).finally(() => {
    if (pending.get(key)?.request === request) pending.delete(key)
  })
  pending.set(key, { started, request })
  return request
}

export async function readHistory(range: Range, enabled: readonly NativeSource[], paths = sourcePaths(),
  capturedAt = Date.now()): Promise<SessionHistory> {
  const { agents, sources } = await scan(range, paths, capturedAt, enabled, true)
  return { capturedAt, range, agents, sources }
}

async function scan(range: Range, paths: ReturnType<typeof sourcePaths>, now: number,
  enabled: readonly FeedSource[], deep = false): Promise<Feed> {
  // Match the transcript adapter's two-minute inactivity timeout. A terminal
  // event (idle or error) removes an external session on the very next poll.
  const since = now - (range === 'realtime' ? activeWindow : hours[range] * hour)
  const agents: Agent[] = []
  const runtime: Agent[] = []
  const seen = new Set<string>()
  const sources: Source[] = []
  async function add(name: FeedSource, path: string, read: (source: Source) => Promise<Agent[]>) {
    if (!enabled.includes(name)) return
    const source: Source = { name, count: 0 }
    sources.push(source)
    try {
      await stat(path)
      const observations = new Map<string, Agent>()
      for (const observation of await read(source)) {
        const agent = observedAgent(observation, now)
        if (seen.has(agent.id) || agent.id.startsWith('office:')) {
          source.note = 'Duplicate or reserved ID skipped'
          continue
        }
        const prior = observations.get(agent.id)
        if (prior) source.note = 'Duplicate ID reconciled'
        observations.set(agent.id, prior ? latest(prior, agent) : agent)
      }
      for (const agent of observations.values()) {
        seen.add(agent.id)
        if (deep || range === 'realtime') {
          if (agent.updatedAt === undefined || agent.updatedAt < since || agent.updatedAt > now + 5000) continue
          if (!deep) {
            runtime.push(agent)
            if (agent.status !== 'working' && agent.status !== 'waiting') continue
          }
        }
        agents.push(agent)
        source.count++
      }
    } catch (error) {
      source.note = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'Not found' : 'Could not read source'
    }
  }
  await add('Codex', paths.codex, source => sessions('Codex', paths.codex, since, now, source, deep))
  await add('Claude Code', paths.claude, source => sessions('Claude Code', paths.claude, since, now, source, deep))
  await add('OpenCode', paths.opencode, async source => openCodeAgents(paths.opencode, since, now, source, deep))
  if (deep) return { agents, sources }
  await add('Custom JSON', paths.custom, async (source) => {
    const custom: Agent[] = []
    let invalid = 0
    for (const file of await filesIn(paths.custom, '.json')) {
      try {
        const data = JSON.parse(await readFileParts(file))
        for (const item of Array.isArray(data) ? data : [data]) {
          try {
            custom.push(snapshot(item, file.time))
          } catch {
            invalid++
          }
        }
      } catch {
        invalid++
      }
    }
    if (invalid) source.note = invalid + ' invalid snapshots skipped'
    return custom
  })
  return range === 'realtime' ? { agents, runtime, sources } : { agents, sources }
}
