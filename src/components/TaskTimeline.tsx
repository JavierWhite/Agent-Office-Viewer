import { useState } from 'react'
import { member } from '../data/crew'
import { elapsed, timeline } from '../engine/timeline'
import type { Mission, Update } from '../types/atlas'
import { savedZone } from './OfficeClock'
import './taskTimeline.css'

const events: Record<Update['kind'], string> = {
  start: 'Started work',
  assign: 'Assigned work',
  chat: 'Met in the break room',
  work: 'Submitted a report',
  issue: 'Reported an issue',
  result: 'Delivered a summary',
  file: 'Proposed a file change',
  stop: 'Stopped work',
  test: 'Updated test results',
  review: 'Updated the review',
  swarm: 'Updated the team',
  handoff: 'Passed work to lead',
}

const groups = ['All', 'Assignments', 'Reports', 'Issues'] as const
export function TaskTimeline({ task }: { task: Mission }) {
  const [filter, choose] = useState<typeof groups[number]>('All')
  const [expanded, expand] = useState(false)
  const { bins, duration, peak } = timeline(task.events, task.started, task.ended)
  const display = task.events.filter(e => filter === 'All' || (filter === 'Assignments' ? e.kind === 'assign' || e.kind === 'handoff'
    : filter === 'Reports' ? e.kind === 'work' : e.kind === 'issue'))
  const time = new Intl.DateTimeFormat(undefined, {
    timeZone: savedZone() || undefined, timeStyle: 'medium',
  })
  return (
    <section className="task-trace" aria-label="Task timeline">
      <div className="hr-heading">
        <strong>Activity · {task.events.length} {task.events.length === 1 ? 'event' : 'events'}</strong>
        <span className="hr-muted">{task.ended ? 'Duration' : 'Last event +'} {elapsed(duration)}</span>
      </div>
      {bins.length > 1 && (
        <div className="trace-chart" role="img"
          aria-label={'Events over ' + elapsed(duration) + ', peak ' + peak + ' per interval, issues in red'}>
          {bins.map(({ total, issues }, i) => (
            <span key={i} title={'+' + elapsed(i * duration / bins.length) + ' · ' + total + ' events · ' + issues + ' issues'}>
              <i className="trace-issues" style={{ height: issues * 100 / peak + '%' }} />
              <i style={{ height: (total - issues) * 100 / peak + '%' }} />
            </span>
          ))}
        </div>
      )}
      <div className="trace-filter" role="group" aria-label="Filter activity">
        {groups.map(group => <button type="button" key={group} aria-pressed={group === filter}
          onClick={() => { choose(group); expand(false) }}>{group}</button>)}
      </div>
      {!display.length && <p role="status" className="hr-muted">No {filter === 'All' ? 'activity' : filter.toLowerCase()} recorded for this task.</p>}
      <ol className="hr-events" aria-label="Recent task activity">
        {display.slice(expanded ? 0 : -3).reverse().map((event, i) => (
          <li key={i} data-kind={event.kind}>
            <time dateTime={new Date(event.at).toISOString()} title={time.resolvedOptions().timeZone}>
              {time.format(event.at)}
            </time>
            <span>
              <b>{member(event.by)?.name ?? 'Office'}</b> · {events[event.kind]}
              {event.to && member(event.to) && ' → ' + member(event.to)?.name}
            </span>
          </li>
        ))}
      </ol>
      {display.length > 3 && (
        <button type="button" className="hr-link" aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? 'Show recent activity' : 'Show all activity (' + display.length + ')'}
        </button>
      )}
    </section>
  )
}
