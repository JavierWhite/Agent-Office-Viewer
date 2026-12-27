import { useState } from 'react'
import { Link } from 'react-router-dom'
import { atlas, member } from '../data/crew'
import type { AtlasController } from '../hooks/useAtlas'
import type { MissionStatus } from '../types/atlas'
import { Icon } from './Icon'
import { Portrait } from './Portrait'
import { TaskTimeline } from './TaskTimeline'
import { LocalRunStatus } from './LocalRunStatus'
import { savedZone } from './OfficeClock'
import { ReviewDialog } from './ReviewDialog'

const statuses: Record<MissionStatus, string> = {
  running: 'In progress',
  done: 'Completed',
  blocked: 'Blocked',
  cancelled: 'Cancelled',
  failed: 'Failed',
  review: 'Approval needed',
  applied: 'Changes applied',
  rejected: 'Changes rejected',
}
export function TaskReview({ office, live }: { office: AtlasController; live: boolean }) {
  const [selected, select] = useState('')
  const [dialog, setDialog] = useState('')
  const tasks = live ? office.missions : []
  const task = tasks.find((m) => m.id === selected) ?? tasks[0]
  const pending = tasks.find((m) => m.status === 'review')
  const reviewing = tasks.find((m) => m.id === dialog && ['review', 'running'].includes(m.status))
  const log = task?.events ?? []
  const reports = log.filter((e) => e.kind === 'work')
  const assignments = log.filter((e) => e.kind === 'assign')
  const issues = log.filter((e) => e.kind === 'issue')
  const summary = log.findLast((e) => e.kind === 'result') ?? issues.at(-1)
  const active = task?.status === 'running'
  const project = task?.project
  const tests = project?.result
  const testing = active && project?.test !== 'none'
  const canReview = project && (task.status === 'review' || (active && project.count > 0))
  return (
    <section className="panel hr-tasks">
      <div className="panel-head">
        <h2><Icon name="shield" size={21} />Atlas tasks</h2>
        {pending ? (
          <button
            className="hr-badge hr-review"
            onClick={() => {
              select(pending.id)
              setDialog(pending.id)
            }}
            disabled={!office.connected}
          >
            1 approval needed <Icon name="right" size={14} />
          </button>
        ) : (
          live && office.connected && <span className="hr-muted">No pending approvals</span>
        )}
      </div>
      {!task ? (
        <div className="hr-empty">
          <Portrait agent={atlas} size={58} />
          <div>
            <strong>{!live ? 'Demo mode' : !office.connected ? 'Waiting for Atlas' : 'No tasks yet'}</strong>
            <p>
              {!live ? 'Switch to Live to review tasks and approve project changes.'
                : !office.connected ? 'The local office will reconnect automatically.'
                  : 'Give Atlas a task in the office. Project changes will appear here for approval.'}
            </p>
            <Link to="/">Go to Office <Icon name="right" size={15} /></Link>
          </div>
        </div>
      ) : (
        <div key={task.id} className="hr-task-body">
          <div className="hr-current">
            <Portrait agent={member(task.active) ?? atlas} size={48} />
            <div>
              <select
                aria-label="Atlas task history"
                value={task.id}
                onChange={(e) => select(e.target.value)}
              >
                {tasks.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} · {new Date(m.started).toLocaleString(undefined, { timeZone: savedZone() || undefined })}
                  </option>
                ))}
              </select>
              <div className="hr-inline">
                <strong className={'hr-state hr-' + task.status}>{statuses[task.status]}</strong>
                {active && office.connected && task.active && <span>{member(task.active)?.name ?? 'Agent'} working</span>}
                {project && (
                  <span>{project.name} · {project.count} proposed {project.count === 1 ? 'file' : 'files'}</span>
                )}
              </div>
            </div>
          </div>
          <LocalRunStatus office={office} mission={task} onRetried={() => select('')} />
          <div className="hr-inline hr-totals">
            <span><b>{assignments.length}</b> assigned</span>
            <span><b>{reports.length}</b> reports</span>
            <span><b>{issues.length}</b> issues</span>
            {project && (
              <span>{tests ? 'Tests · ' + tests.status : testing ? 'Tests pending' : 'Tests not run'}</span>
            )}
          </div>
          {canReview && (
            <button
              className="control hr-primary"
              onClick={() => setDialog(task.id)}
              disabled={!office.connected}
            >
              <Icon name="code" /> {active ? 'View live changes' : 'Review changes'}
              <Icon name="right" size={15} />
            </button>
          )}
          {summary && (
            <details className="hr-details">
              <summary>{summary.kind === 'result' ? 'Read Atlas’s summary' : 'Read latest issue'}</summary>
              <p>{summary.text}</p>
            </details>
          )}
          {log.length > 0 && <TaskTimeline task={task} />}
          {!office.connected && <p role="status">Reconnecting. The last known task state is shown.</p>}
        </div>
      )}
      {reviewing && live && <ReviewDialog mission={reviewing} close={() => setDialog('')} />}
    </section>
  )
}
