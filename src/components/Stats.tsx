import { departments, statuses, teamClass, type Agent } from '../types/agent'
import { LiveAgentStatus, type Workflow } from './LiveAgentStatus'
import { ModelUsage } from './ModelUsage'
import { activityOf } from '../engine/agentStatus'
import { Status } from './Status'
import { Icon, type IconName } from './Icon'

export function Stats({ agents, live, zone, workflow }: { agents: Agent[]; live: boolean; zone: string; workflow: Workflow }) {
  const confirmed = agents.filter(a => !a.runtimeStatus || a.runtimeStatus === 'running' || a.runtimeStatus === 'waiting' || a.runtimeStatus === 'failed')
  function chart(
    title: string,
    icon: IconName,
    key: 'modelType' | 'department' | 'harness',
    keys: readonly string[],
  ) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2>
            <Icon name={icon} size={21} />
            {title}
          </h2>
        </div>
        <div className="p-6 space-y-5">
          {keys.map((name) => {
            const count = agents.filter((a) => a[key] === name).length
            return (
              <div key={name}>
                <div className="flex justify-between capitalize font-bold gap-4 break-all">
                  {name}
                  <span>{count}</span>
                </div>
                <div className="bar">
                  <div
                    className={key === 'department' ? teamClass(name) : undefined}
                    style={{ width: (100 * count) / (agents.length || 1) + '%' }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </section>
    )
  }
  return (
    <div className="space-y-6">
      <ModelUsage live={live} zone={zone} />
      {live && <LiveAgentStatus workflow={workflow} zone={zone} />}
      <h2 className="font-bold text-lg">{live ? 'Office seats and visible sessions' : 'Demo seats'}</h2>
      <div className="totals panel">
        {statuses.map((status) => (
          <div key={status}>
            <Status value={status} />
            <strong className="display text-[42px]">
              {confirmed.filter((a) => activityOf(a) === status).length}
            </strong>
          </div>
        ))}
      </div>
      <p>{confirmed.filter(a => activityOf(a) === 'meeting').length} in meetings
        {live && <> · {agents.length - confirmed.length} other session or stale states. See Runtime agents for execution totals.</>}
      </p>
      <div className="groups">
        {chart('Departments', 'teams', 'department', departments)}
        {chart(
          'Deployment',
          'chip',
          'modelType',
          agents.some((a) => a.modelType === 'unknown') ? ['cloud', 'local', 'unknown'] : ['cloud', 'local'],
        )}
        {chart('Harnesses', 'terminal', 'harness', [...new Set(agents.map((a) => a.harness))])}
      </div>
      <p>
        {agents.length} seats · {agents.filter((a) => a.parentAgentId).length} with a reporting line
      </p>
    </div>
  )
}
