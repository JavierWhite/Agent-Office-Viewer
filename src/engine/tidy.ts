import type { Agent } from '../types/agent.ts'
import type { Mission } from '../types/atlas.ts'

/** Session ID to its last activity when it was cleared. */
export type Cleared = Record<string, number>
const longest = 31 * 24 * 3600000

const resident = (agent: Agent) => agent.id.startsWith('office:')

// Failed sessions stay until someone looks at them. A quiet lead stays while
// any of its subagents is still working.
export function finishedSessions(agents: Agent[]) {
  const sessions = agents.filter(agent => !resident(agent))
  const byId = new Map(sessions.map(agent => [agent.id, agent]))
  const keep = new Set<string>()
  for (const agent of sessions) {
    if (agent.status === 'idle') continue
    for (let next: Agent | undefined = agent; next && !keep.has(next.id); next = byId.get(next.parentAgentId ?? ''))
      keep.add(next.id)
  }
  return sessions.filter(agent => !keep.has(agent.id))
}

// New activity brings a cleared session back.
export function isCleared(agent: Agent, cleared: Cleared) {
  return !resident(agent) && agent.status === 'idle' && Object.hasOwn(cleared, agent.id) &&
    (agent.updatedAt ?? 0) <= cleared[agent.id]
}

export function clearSessions(cleared: Cleared, agents: Agent[], now: number): Cleared {
  // No view goes back further than 30 days, so older entries have no effect.
  const kept = Object.entries(cleared).filter(([, at]) => typeof at === 'number' && at > now - longest)
  return Object.fromEntries([...kept, ...agents.map(agent => [agent.id, agent.updatedAt ?? now] as const)])
}

export interface SpareSpecialist { agent: Agent; used: boolean }
// Atlas, leads and one specialist per team always stay. Prefer to keep whoever
// worked most recently.
export function spareSpecialists(agents: Agent[], missions: Pick<Mission, 'events'>[]): SpareSpecialist[] {
  const last = new Map<string, number>()
  for (const mission of missions) for (const event of mission.events)
    last.set(event.by, Math.max(last.get(event.by) ?? 0, event.at))
  const teams = new Map<string, Agent[]>()
  for (const agent of agents) if (resident(agent) && agent.rank === 'worker' && agent.parentAgentId) {
    const team = teams.get(agent.parentAgentId)
    if (team) team.push(agent)
    else teams.set(agent.parentAgentId, [agent])
  }
  return [...teams.values()].flatMap(team => {
    const idle = team.filter(agent => agent.status === 'idle' && !agent.chatting && !agent.visitLead)
    const keep = idle.length === team.length
      ? idle.reduce((a, b) => (last.get(b.id) ?? 0) > (last.get(a.id) ?? 0) ? b : a) : undefined
    return idle.filter(agent => agent !== keep).map(agent => ({ agent, used: last.has(agent.id) }))
  })
}
