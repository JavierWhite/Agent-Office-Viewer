import type { Agent } from '../types/agent.ts'
import type { Mission, MissionStatus } from '../types/atlas.ts'

export const outcomes: Record<MissionStatus, string> = {
  running: 'In progress', done: 'Completed', failed: 'Failed', blocked: 'Blocked',
  cancelled: 'Cancelled', review: 'Approval needed', applied: 'Applied', rejected: 'Rejected',
}

// The seating chart represents office roles. Only the selected mission's
// event log can supply assignments, credited work and reported issues.
export function debrief(agents: Agent[], mission?: Mission) {
  const ceo = agents.find(a => a.rank === 'ceo')
  if (!ceo) return []
  const leads = agents.filter(a => a.rank === 'lead' && a.parentAgentId === ceo.id)
  const events = mission?.events ?? []
  const owners = new Map<string, string>()
  for (const event of events) {
    if (event.kind === 'assign' && event.to) owners.set(event.to, event.by)
  }
  return [ceo, ...leads].map(agent => {
    const chair = agent === ceo
    const group = new Set([agent.id])
    if (chair) {
      for (const e of events) group.add(e.by)
    } else {
      for (const [id, owner] of owners) if (owner === agent.id) group.add(id)
    }
    const log = events.filter(e => group.has(e.by))
    const assignments = new Set(log.flatMap(e => e.kind === 'assign' && e.to ? [e.to] : []))
    const reports = new Set(log.filter(e => e.kind === 'work').map(e => e.by))
    const issues = log.filter(e => e.kind === 'issue')
    const engaged = chair || owners.has(agent.id) || log.length > 0
    const result = log.findLast(e => e.by === agent.id && e.kind === (chair ? 'result' : 'work'))
    const update = result ?? issues.at(-1) ?? log.findLast(e => e.kind === 'work')
    const author = update && agents.find(a => a.id === update.by)
    const summary = !mission ? 'No task on the agenda.'
      : chair ? outcomes[mission.status] + (mission.project?.result ? ' · Tests ' + mission.project.result.status : '')
      : !engaged ? 'No assignment recorded for this team.'
      : !log.length ? 'Assigned · no activity reported yet'
      : (reports.size === 1 ? '1 contributor' : reports.size + ' contributors') +
        (issues.length ? ' · Issues reported' : ' · No issues reported')
    return { agent, chair, summary, engaged, assignments: assignments.size, reports: reports.size,
      issues: issues.length, last: log.at(-1)?.at,
      // Only published output, never prompts, assignment briefs, paths or chat.
      excerpt: update && { author: author?.name ?? 'Past contributor', kind: update.kind,
        text: update.text.length > 450 ? update.text.slice(0, 450) + '…' : update.text } }
  })
}
