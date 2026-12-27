import { useState } from 'react'
import type { AtlasController } from '../hooks/useAtlas'
import type { Inbox } from '../hooks/useInbox'
import { Icon } from './Icon'
import './dashboardHistory.css'

type View = 'Notifications' | 'History' | 'Recovery'

export function DashboardHistory({ office, inbox }: { office: AtlasController; inbox: Inbox }) {
  const [view, choose] = useState<View>()
  const [confirm, setConfirm] = useState<string[]>([])
  const [message, report] = useState('')
  const archived = office.archived ?? []
  const locked = !office.connected || office.sending
  const { completed, visible, cleared, mark } = inbox
  const counts = { Notifications: visible.length, History: completed.length, Recovery: cleared.length + archived.length }
  const views: View[] = ['Notifications', 'History', 'Recovery']
  function select(next?: View) {
    choose(next)
    setConfirm([])
    report('')
  }
  async function move(action: 'clear' | 'restore', ids: string[]) {
    const error = await office.submit({ history: { action, ids } })
    setConfirm([])
    if (!error) choose(action === 'restore' ? 'History' : 'Recovery')
    report(error || (action === 'clear' ? 'Moved to Recovery.' : 'Restored to task history.'))
  }
  const history = view === 'History'
  const recovery = view === 'Recovery'
  function notifications() {
    const entries = recovery ? cleared : visible
    const label = recovery ? 'Restore' : 'Clear'
    return (
      <div>
        <div className="hr-actions">
          <b>{recovery ? 'Cleared notifications' : 'Dashboard notifications'}</b>
          {!!entries.length && <button className="hr-link" onClick={() => {
            mark(entries.map((n) => n.id), !recovery)
            report(recovery ? 'Notifications restored.' : 'Notifications cleared. Restore them in Recovery.')
          }}>{label} notifications</button>}
        </div>
        {!entries.length && <p className="hr-muted">{recovery ? 'No cleared notifications.' : 'All caught up.'}</p>}
        <ul>{entries.map((n) => (
          <li key={n.id}>
            <div>{n.label}<small>{n.kind}{n.at > 0 && ' · ' + new Date(n.at).toLocaleString()}</small></div>
            <button className="hr-link" aria-label={label + ' notification for ' + n.label}
              onClick={() => mark([n.id], !recovery)}>{label}</button>
          </li>
        ))}</ul>
        <p className="hr-muted">Notification preferences apply to this browser. Active tasks and approvals stay visible.</p>
      </div>
    )
  }
  const reports = history ? completed : archived
  return (
    <section className="panel hr-inbox" aria-label="Dashboard activity">
      <div className="hr-inbox-tabs">
        {views.map((name) => (
          <button key={name} aria-expanded={view === name} onClick={() => select(view === name ? undefined : name)}>
            <Icon name={name === 'Notifications' ? 'bell' : name === 'Recovery' ? 'recover' : 'history'} size={17} />
            {name} <span>{counts[name]}</span>
          </button>
        ))}
      </div>
      {view && <div className="hr-inbox-panel">
        {message && <p role="status">{message}</p>}
        {!history && notifications()}
        {(history || recovery) && <div>
          <div className="hr-actions">
            <b>{history ? 'Finished tasks' : 'Cleared tasks'}</b>
            {reports.length > 0 && !confirm.length && <button className="hr-link"
              disabled={locked} onClick={() => {
                const ids = reports.map((m) => m.id)
                if (history) setConfirm(ids)
                else void move('restore', ids)
              }}>{history ? 'Clear history' : 'Restore history'}</button>}
          </div>
          {confirm.length > 0 && <div className="hr-confirm" role="group" aria-label="Confirm clearing history">
            <p>Move {confirm.length} finished {confirm.length === 1 ? 'task' : 'tasks'} to Recovery for everyone on this office server?
              You can restore the reports and their notifications. Project files and external sessions stay untouched.</p>
            <div className="hr-actions">
              <button className="control" onClick={() => setConfirm([])}>Cancel</button>
              <button className="control hr-primary" disabled={locked}
                onClick={() => move('clear', confirm)}>Move to Recovery</button>
            </div>
          </div>}
          {!reports.length && <p className="hr-muted">{history ? 'No finished tasks.' : 'No cleared tasks.'}</p>}
          <ul>{reports.map((m) => (
            <li key={m.id}>
              <div>{m.title}<small>{m.status} · {new Date(m.started).toLocaleString()}</small></div>
              <button className="hr-link" disabled={locked || !!confirm.length}
                aria-label={(history ? 'Clear task ' : 'Restore task ') + m.title}
                onClick={() => history ? setConfirm([m.id]) : move('restore', [m.id])}>
                {history ? 'Clear' : 'Restore'}
              </button>
            </li>
          ))}</ul>
          <p className="hr-muted">History is shared across this office. Recovery holds cleared reports until restored.</p>
        </div>}
      </div>}
    </section>
  )
}
