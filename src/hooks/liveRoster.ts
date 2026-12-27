import { crew, member } from '../data/crew.ts'
import { runtimeSnapshot, type RuntimeView } from '../engine/workflow.ts'
import type { Agent } from '../types/agent.ts'

export function liveRoster(snapshot: Agent[] | undefined, connected: boolean): Agent[] {
  return (snapshot ?? crew).map(seat => {
    const resident = member(seat.id)
    // Public snapshots omit voices. Keep the local identity while accepting
    // the service's observed harness, route and activity without recomputing them.
    const agent = { ...resident, ...seat, voice: resident?.voice, avatar: resident?.avatar ?? seat.avatar }
    if (connected && snapshot) return agent
    return { ...agent, status: 'idle', runtimeStatus: 'stale', runtimeTask: undefined,
      tool: undefined, chatting: undefined, visitLead: undefined }
  })
}

export function disconnectedRuntime(previous: RuntimeView | undefined, at: number): RuntimeView {
  // Record the disconnect at its real time, without advancing the last successful observation.
  return { ...runtimeSnapshot(previous, [], at, false), at: previous?.at ?? 0 }
}

export function visibleVisitors(visitors: Agent[], fresh: boolean): Agent[] {
  if (fresh) return visitors
  return visitors.map(agent => agent.status === 'working' || agent.status === 'waiting'
    ? { ...agent, status: 'idle', runtimeStatus: 'stale', tool: undefined, chatting: undefined, visitLead: undefined }
    : agent)
}
