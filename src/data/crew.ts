import { sampleAgents } from './agents.ts'
import type { Agent, Department } from '../types/agent.ts'
import { localModel, managerModel, type Harness, type Mission, type Roster, type RosterChange } from '../types/atlas.ts'
import { personalities } from './personalities.ts'

export interface Member extends Agent {
  harness: Harness
  voice: string
}
export const crew: Member[] = sampleAgents.map(
  ({ id, name, department, role, rank, avatar, parentAgentId, skills }) => ({
    id: 'office:' + id,
    name,
    department,
    role,
    rank,
    avatar,
    skills,
    voice: personalities[id],
    parentAgentId: parentAgentId ? 'office:' + parentAgentId : undefined,
    harness: rank === 'ceo' ? 'Codex' : rank === 'lead' ? 'Claude Code' : 'OpenCode',
    model: localModel,
    modelType: 'local',
    status: 'idle',
  }),
)
export const atlas = crew[0]
export const leads = crew.filter((a) => a.rank === 'lead')
const residents = crew.slice()
export const defaults = crew.map(a => ({ ...a, skills: [...a.skills] }))
let archived: Member[] = []
export const member = (id?: string) => crew.find((a) => a.id === id) ?? archived.find((a) => a.id === id)

// Every department must retain at least one specialist after a vote.
export function staffingCandidates<T extends Agent>(team: T[]): T[] {
  const workers = team.filter((a) => a.rank === 'worker')
  return workers.filter((a) => workers.some((b) => a !== b && a.parentAgentId === b.parentAgentId))
}

// One roster per local service. Preserve lead identity and retain historical credits.
export function configureCrew(roster: Roster) {
  const people = [...residents]
  for (const [i, resident] of people.entries()) Object.assign(resident, defaults[i])
  for (const [i, spec] of roster.additions.entries()) {
    const lead = leads.find((a) => a.id === spec.lead)!
    people.push({
      id: spec.id, name: spec.name, role: spec.role, parentAgentId: lead.id,
      department: lead.department, harness: spec.harness, rank: 'worker',
      model: localModel, modelType: 'local', status: 'idle', skills: [spec.role],
      voice: 'A ' + spec.role + ' on the ' + lead.department + ' team.',
      accent: 299 + i * 137,
    })
  }
  for (const a of people) {
    const profile = roster.profiles?.[a.id]
    if (!profile) continue
    a.harness = profile.harness
    a.model = profile.model
    a.modelType = profile.deployment === 'cloud' ? 'cloud' : 'local'
    a.skills = [...profile.skills]
    a.role = profile.role
    if (a.id.startsWith('office:custom-')) a.voice = 'A ' + a.role + ' on the ' + a.department + ' team.'
  }
  const reserve = new Set(roster.removed)
  archived = people.filter((a) => reserve.has(a.id))
  crew.splice(0, crew.length, ...people.filter((a) => !reserve.has(a.id)))
}
export function staffing(mission?: Mission, activeAgent?: string): Agent[] {
  // Chat and staffing votes use the local model directly, without launching the agent's harness.
  if (activeAgent) return crew.map((a) => (a.id === activeAgent
    ? { ...a, status: 'working', model: localModel, modelType: 'local', harness: 'Ollama' } : a))
  if (!mission) return crew
  const running = mission.status === 'running'
  const pending = new Set<string>()
  const started = new Set<string>()
  const issues = new Set<string>()
  for (const { by, kind, to, turn } of mission.events) {
    if (kind === 'assign' && to) pending.add(to)
    // Helping a peer starts a turn but leaves the helper's own assignment pending.
    if (kind === 'start') started.add(by)
    if (turn || kind === 'stop') started.delete(by)
    if (kind === 'assign' || kind === 'work' || kind === 'result' || kind === 'issue') {
      pending.delete(by)
      started.delete(by)
      if (kind === 'issue') issues.add(by)
      else issues.delete(by)
    }
  }
  return crew.map((a) => {
    const visitLead = running && mission.checkIn?.manager === a.id ? mission.checkIn.lead : undefined
    const chatting = running && mission.meeting?.includes(a.id)
    const working =
      running && started.has(a.id) && (mission.active === a.id || mission.parallel?.includes(a.id))
    const failed = (running || mission.status === 'failed' || mission.status === 'blocked') && issues.has(a.id)
    const status = visitLead ? 'working' : chatting
      ? 'idle'
      : working
        ? 'working'
        : failed
          ? 'error'
          : running && pending.has(a.id)
            ? 'waiting'
            : 'idle'
    const assignedModel = running || mission.status === 'review' ? mission.allocations?.[a.id]?.model : undefined
    const harness = assignedModel === managerModel ? 'Codex' : a.harness
    return {
      ...a,
      status,
      chatting,
      visitLead,
      harness,
      tool: working ? harness : undefined,
      model: assignedModel ?? a.model,
      modelType: assignedModel ? assignedModel === managerModel ? 'cloud' : 'local' : a.modelType,
    }
  })
}

// An idle specialist can still own files, be in a meeting or have a pending
// assignment. Retain participants through the last retry and final synthesis.
export function reserved(mission?: Mission): Set<string> {
  if (mission?.status !== 'running') return new Set()
  const held = new Set([...mission.meeting ?? [], ...mission.parallel ?? [], ...mission.ownerIds ?? []])
  if (mission.active) held.add(mission.active)
  if (mission.checkIn) held.add(mission.checkIn.manager)
  let routing = mission.active === atlas.id
  for (const event of mission.events) {
    held.add(event.by)
    if (event.kind === 'assign' && event.to) {
      held.add(event.to)
      if (event.by === atlas.id) routing = false
    }
  }
  const swarm = mission.swarm === 'requested' || mission.swarm === 'active'
  for (const agent of crew)
    if (agent.rank === 'worker' && (routing || swarm || agent.parentAgentId === mission.active))
      held.add(agent.id)
  return held
}

const specialists: Record<Department, [string, string][]> = {
  Dev: [['Ada', 'Integration Engineer'], ['Rune', 'Tools Developer'], ['Otis', 'Performance Engineer']],
  Art: [['Sora', 'Lighting Artist'], ['Rhea', 'Character Artist'], ['Inka', 'Texture Artist']],
  Management: [['Pax', 'Release Manager'], ['Dana', 'Operations Analyst'], ['Reed', 'Project Planner']],
  QA: [['Quinn', 'Regression Tester'], ['Theo', 'Integration Tester'], ['Linh', 'Performance Tester']],
  'Security Reviewer': [['Cipher', 'Code Reviewer'], ['Vale', 'Access Reviewer'], ['Gale', 'Dependency Reviewer']],
  Research: [['Sage', 'Research Analyst'], ['Sol', 'Experiment Designer'], ['Uma', 'Systems Researcher']],
}

// Prefer restoring the same identity and harness. Names stay unique across
// departments, including specialists on reserve who retain historical credits.
export function nextSpecialist(lead: Member, roster: Roster): RosterChange {
  const reserve = roster.removed.find(id =>
    defaults.some(a => a.id === id && a.parentAgentId === lead.id) ||
    roster.additions.some(a => a.id === id && a.lead === lead.id))
  if (reserve) return { action: 'restore', id: reserve }
  const names = new Set([...defaults, ...roster.additions].map(a => a.name.toLowerCase()))
  const options = specialists[lead.department]
  for (let index = 0; ; index++) {
    const [base, role] = options[index % options.length]
    const round = Math.floor(index / options.length) + 1
    const name = round === 1 ? base : base + ' ' + round
    if (!names.has(name.toLowerCase())) return { action: 'add', lead: lead.id, name, role, harness: 'OpenCode' }
  }
}
