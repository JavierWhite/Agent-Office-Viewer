import type { Agent } from '../types/agent'
import { Icon } from './Icon'

function counts(values: string[]) {
  const groups = new Map<string, number>()
  for (const value of values) groups.set(value, (groups.get(value) ?? 0) + 1)
  return Array.from(groups).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

export function SessionUsage({ agents, live }: { agents: Agent[]; live: boolean }) {
  const sessions = live ? agents.filter((a) => !a.id.startsWith('office:')) : agents
  const harnesses = counts(sessions.map((a) => a.harness))
  const local = sessions.filter((a) => a.modelType === 'local').length
  const cloud = sessions.filter((a) => a.modelType === 'cloud').length
  const unknown = sessions.length - local - cloud
  const working = agents.filter((a) => a.status === 'working')
  const programs = counts(working.map((a) => a.tool || a.harness))
  return (
    <section className="panel hr-usage">
      <div className="panel-head">
        <h2><Icon name="stats" size={21} />Usage &amp; programs</h2>
        <span className="hr-muted">{live ? 'Live feed' : 'Demo data'}</span>
      </div>
      <div className="hr-usage-body">
        <div className="hr-measures">
          <div>
            <strong className="display">{sessions.length}</strong>{live ? 'Sessions' : 'Sample agents'}
          </div>
          <div><strong className="display">{local}</strong>Local model</div>
          <div><strong className="display">{cloud}</strong>Cloud model</div>
        </div>
        {harnesses.length ? (
          <ul className="hr-bars" aria-label="Usage by harness">
            {harnesses.map(([name, n]) => (
              <li key={name}>
                <span>{name}</span>
                <span aria-hidden="true"><i style={{ width: (100 * n) / sessions.length + '%' }} /></span>
                <strong>{n}</strong>
              </li>
            ))}
          </ul>
        ) : <span className="hr-muted">No sessions reported in this time range.</span>}
        <div>
          <strong>
            Programs in use · {working.length} working {working.length === 1 ? 'agent' : 'agents'}
          </strong>
          <div className="hr-inline">
            {programs.map(([name, n]) => (
              <span className="chip" key={name}><i />{name} <b>×{n}</b></span>
            ))}
            {!programs.length && <span className="hr-muted">No current activity.</span>}
          </div>
        </div>
        <p className="hr-muted">
          {unknown > 0 && <>{unknown} with unknown model deployment. </>}
          {live
            ? 'Counts use the selected session range. Programs reflect activity reported by agents, including the Atlas team.'
            : 'These counts are from the demo office.'}
        </p>
      </div>
    </section>
  )
}
