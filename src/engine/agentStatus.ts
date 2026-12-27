import type { Agent, AgentStatus } from '../types/agent.ts'
import type { MissionStatus, OfficeState } from '../types/atlas.ts'

export type Activity = AgentStatus | 'meeting'

const tasks: Record<MissionStatus, string> = {
  running: 'Task in progress',
  done: 'Task completed',
  cancelled: 'Task cancelled',
  failed: 'Task failed',
  blocked: 'Task blocked',
  review: 'Awaiting approval',
  applied: 'Changes applied',
  rejected: 'Changes rejected',
}

export function activityOf(agent: Agent): Activity {
  // The office animation seats both participants away from their desks.
  return agent.chatting || agent.visitLead ? 'meeting' : agent.status
}

export function agentStatus(office: OfficeState, sessions: Agent[] = []) {
  if (!office.agents) return
  // One source for each seat. Never assign a native worker to an idle resident by name.
  const external = sessions.filter(a => !a.id.startsWith('office:')).map(a =>
    (a.status === 'working' || a.status === 'waiting') &&
    !['running', 'starting', 'queued', 'waiting'].includes(a.runtimeStatus ?? '')
      ? { ...a, status: 'idle' as const } : a)
  const team = [...office.agents, ...external]
  const groups: Record<Activity | 'all', Agent[]> = {
    all: team, working: [], meeting: [], waiting: [], idle: [], error: [],
  }
  for (const agent of team) groups[activityOf(agent)].push(agent)
  const task = office.missions[0]
  let phase = task ? tasks[task.status] : 'No active task'
  if (task?.status === 'running' && task.swarm === 'active') phase = 'Swarm in progress'
  if (office.vote?.status === 'running') phase = 'Staffing vote in progress'
  if (office.vote?.status === 'pending') phase = 'Staffing decision needed'
  if (office.chatAgent) phase = 'Direct chat'
  const workers = external.filter(a => a.status === 'working')
  if (workers.length && !office.chatAgent && task?.status !== 'running' && !office.vote?.active) {
    phase = workers.length + (workers.length === 1 ? ' active session' : ' active sessions')
  }
  return { groups, phase }
}
