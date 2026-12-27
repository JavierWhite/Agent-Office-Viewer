import { runtimeStatuses, type Agent, type RuntimeStatus } from '../types/agent.ts'
import type { OfficeState } from '../types/atlas.ts'

export const stages = ['in progress', 'awaiting review', 'approved', 'blocked', 'archived'] as const
export interface CharacterRecord {
  id: string
  name: string
  owner: string
  portrait: string
  blend: string
  glb: string
  status: typeof stages[number]
  updatedAt: number
  kind?: 'character' | 'example' | 'placeholder'
  slot?: number | null
  candidate?: boolean
}
export interface Transition {
  id: string
  name: string
  at: number
  task?: string
  previous?: string
  status: string
}

function tally<T extends string>(keys: readonly T[]) {
  return Object.fromEntries(keys.map(key => [key, 0])) as Record<T,number>
}

function unique<T extends {id:string; updatedAt?:number}>(entries:T[]) {
  const selected = new Map<string,T>()
  for (const entry of entries) {
    if (!entry.id?.trim()) continue
    const old = selected.get(entry.id)
    if (old && (old.updatedAt ?? 0) === (entry.updatedAt ?? 0) &&
      'runtimeStatus' in old && terminal.has(String(old.runtimeStatus)) &&
      (!('runtimeStatus' in entry) || !terminal.has(String(entry.runtimeStatus)))) continue
    if (!old || (old.updatedAt ?? 0) <= (entry.updatedAt ?? 0)) selected.set(entry.id, entry)
  }
  return selected
}

export function characterSummary(entries: CharacterRecord[]) {
  const rows = [...unique(entries).values()].filter(row =>
    (!row.kind || row.kind === 'character') && stages.includes(row.status))
  const totals = {registered: 0, ...tally(stages)}
  for (const row of rows) {
    totals[row.status]++
    if (row.status !== 'archived') totals.registered++
  }
  return {rows,totals}
}

export function characterHistory(previous:CharacterRecord[], next:CharacterRecord[], at:number) {
  const prior = unique(characterSummary(previous).rows)
  const history: Transition[] = []
  for (const row of characterSummary(next).rows) {
    const old = prior.get(row.id)
    if (row.status !== old?.status) history.push({id:row.id,name:row.name,at,previous:old?.status,status:row.status})
    prior.delete(row.id)
  }
  for (const row of prior.values()) history.push({id:row.id,name:row.name,at,previous:row.status,status:'removed'})
  return history
}

export interface RuntimeRow {
  id: string
  name: string
  parentAgentId?: string
  status: RuntimeStatus
  task: string
  harness: string
  model?: string
  updatedAt?: number
  direct: number
  missingSince?: number
  activeDirect: number
  descendants: number
}
export interface RuntimeView {
  rows: RuntimeRow[]
  totals: Record<RuntimeStatus,number>
  history: Transition[]
  at: number
  connected: boolean
}

const active = new Set(['running','starting','waiting'])
const terminal = new Set(['completed','failed','cancelled'])
function runtimeName(a:Agent) {
  const name = a.name?.trim()
  if (!name || /^(?:codex|claude(?: code)?|opencode)[\s#-]*[\da-f]{3,}$/i.test(name))
    return a.role || (a.harness + ' session')
  return name
}

export function runtimeSnapshot(previous:RuntimeView | undefined, agents:Agent[], at:number, connected:boolean):RuntimeView {
  if (previous && previous.at > at) return previous
  const prior = unique(previous?.rows ?? [])
  const rows = new Map<string,RuntimeRow>()
  for (const agent of unique(connected ? agents : []).values()) {
    const old = prior.get(agent.id)
    const status = agent.runtimeStatus && runtimeStatuses.includes(agent.runtimeStatus) ? agent.runtimeStatus : 'unknown'
    const task = agent.runtimeTask || 'Task unavailable'
    // Atlas sends ordered full snapshots. A chat ending can legitimately reveal
    // an earlier mission, and two different turns may start in the same millisecond.
    const outdated = old && !agent.id.startsWith('office:') && ((old.updatedAt ?? 0) > (agent.updatedAt ?? 0) ||
      (terminal.has(old.status) && !terminal.has(status) && old.updatedAt === agent.updatedAt && old.task===task))
    rows.set(agent.id, outdated ? {...old,status:terminal.has(old.status) ? old.status : 'stale'} : {
      id:agent.id, name:runtimeName(agent), parentAgentId:agent.parentAgentId,
      task, harness:agent.harness,
      // A seat reverts to its default model after a task. It is not execution history.
      model:agent.id.startsWith('office:') && status !== 'running' ? undefined : agent.model.trim() || undefined,
      updatedAt:agent.updatedAt, status, direct:0, activeDirect:0, descendants:0,
    })
  }
  const changes: Transition[] = []
  for (const old of prior.values()) {
    if (rows.has(old.id)) continue
    // Atlas snapshots replace the full office. A heartbeat may carry no rows.
    if (connected && old.id.startsWith('office:')) {
      changes.push({ id: old.id, name: old.name, task: old.task, at, previous: old.status, status: 'removed' })
      continue
    }
    // Allow a missed sample to recover. A disconnect cannot age anyone out.
    const missingSince = connected ? old.missingSince ?? at : undefined
    if (missingSince !== undefined && at - missingSince >= nativeFreshMs) continue
    rows.set(old.id, {...old, missingSince, status:terminal.has(old.status) ? old.status : 'stale'})
  }
  // Break malformed parent cycles. Keep orphan parent IDs visible without inventing a parent.
  for (const row of rows.values()) {
    row.direct = row.activeDirect = row.descendants = 0
    const seen = new Set([row.id])
    let id = row.parentAgentId
    while (id) {
      if (seen.has(id)) { row.parentAgentId = undefined; break }
      seen.add(id)
      id = rows.get(id)?.parentAgentId
    }
  }
  const totals = tally(runtimeStatuses)
  for (const row of rows.values()) {
    totals[row.status]++
    const last = prior.get(row.id)
    if (row.status !== last?.status || row.task !== last?.task)
      changes.push({id:row.id,name:row.name,task:row.task,at,previous:last?.status,status:row.status})
    let parent = rows.get(row.parentAgentId || '')
    if (parent) {
      parent.direct++
      if (active.has(row.status)) parent.activeDirect++
    }
    while (parent) {
      parent.descendants++
      parent = rows.get(parent.parentAgentId || '')
    }
  }
  return {rows:[...rows.values()],totals,history:[...changes,...(previous?.history ?? [])].slice(0,500),at,connected}
}

// An Atlas resident can participate in multiple missions. Only their latest confirmed
// participation counts. A routing plan or role alone never starts an execution.
export function atlasAgents(office: OfficeState, observedAt = Date.now()): Agent[] {
  const roster = unique(office.agents ?? [])
  const workers = new Map<string,Agent>()
  for (const mission of [...office.missions].sort((a,b)=>a.started-b.started)) {
    const activeIds = new Set([mission.active,...(mission.parallel ?? [])])
    const parents = new Map<string,string>()
    const current = new Map<string,Agent>()
    for (const e of mission.events) {
      if (e.kind === 'assign' && e.to) parents.set(e.to,e.by)
      const agent = roster.get(e.by)
      if (!agent) continue
      if (e.turn && current.has(e.by)) {
        const sender = current.get(e.by)!
        sender.runtimeStatus = e.turn === 'waiting' && mission.status !== 'running' ? 'unknown' : e.turn
        sender.updatedAt = e.at
        continue
      }
      if (!['start','work','result','issue','test','file','stop'].includes(e.kind)) continue
      const test = e.kind==='test' && mission.project?.result?.status
      const runtimeStatus:RuntimeStatus = e.kind==='work' || e.kind==='result' || test==='passed' ? 'completed'
        : e.kind==='stop' ? 'cancelled'
        : e.kind==='issue' || test==='failed' || test==='error' ? 'failed' : 'unknown'
      current.set(e.by,{...agent,parentAgentId:parents.get(e.by),updatedAt:e.at,runtimeStatus,
        runtimeTask:'Task '+mission.id+' · '+(e.kind==='test' ? 'Project tests' : agent.role || e.kind)})
    }
    for (const [id,agent] of current) {
      if (agent.runtimeStatus==='unknown' && mission.status==='running')
        agent.runtimeStatus = activeIds.has(id) ? 'running' : 'waiting'
      workers.set(id,agent)
    }
  }
  for (const id of [office.chatAgent,office.vote?.active]) {
    const agent = id && roster.get(id)
    if (agent) workers.set(agent.id,{...agent,parentAgentId:undefined,runtimeStatus:'running',
      updatedAt:observedAt,
      runtimeTask:id===office.chatAgent?'Direct chat':'Staffing vote'})
  }
  return [...workers.values()]
}

// Atlas is a heartbeat-backed event stream. Native sessions use short polling.
// If a poll hangs, do not advertise old activity as a fresh observation.
export const nativeFreshMs = 6000
export function runtimePulse(runtime: RuntimeView | undefined, atlas: RuntimeView | undefined, now: number) {
  const native = !!runtime?.connected && now - runtime.at <= nativeFreshMs
  const office = !!atlas?.connected
  const rows = new Map<string, RuntimeRow>()
  if (native) for (const row of runtime!.rows) rows.set(row.id, row)
  if (office) for (const row of atlas!.rows) rows.set(row.id, row)
  const running = [...rows.values()].filter(r => r.status === 'running')
  const pending = [...rows.values()].filter(r => r.status === 'queued' || r.status === 'waiting' || r.status === 'starting')
  return { running, pending, native, office, ready: native || office }
}
