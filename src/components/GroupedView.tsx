import { activityOf } from '../engine/agentStatus'
import { departments, teamClass, type Agent } from '../types/agent'
import type { Inspect } from './AgentDetailPanel'
import { Icon } from './Icon'
import { AgentList } from './AgentList'
import { teamIcons } from './FiltersBar'

export function GroupedView({
  agents,
  by,
  inspect,
}: {
  agents: Agent[]
  by: 'department' | 'modelType'
  inspect: Inspect
}) {
  const models = agents.some((a) => a.modelType === 'unknown')
    ? (['local', 'cloud', 'unknown'] as const)
    : (['local', 'cloud'] as const)
  const groups = by === 'department' ? departments : models
  return (
    <div className="groups">
      {groups.map((group) => {
        const items = agents.filter((a) => a[by] === group)
        const working = items.filter(a => ['working','meeting'].includes(activityOf(a))).length
        const icon = group === 'local' || group === 'cloud' || group === 'unknown' ? group : teamIcons[group]
        return (
          <section className="panel" key={group}>
            <div className={'panel-head ' + teamClass(group)}>
              <h2 className="capitalize">
                <Icon name={icon} size={22} />
                {group}
                <span className="count">{items.length}</span>
              </h2>
              {working > 0 && <span className="status working"><i />{working} active</span>}
            </div>
            <AgentList agents={items} inspect={inspect} show={by === 'department' ? 'model' : 'department'} />
          </section>
        )
      })}
    </div>
  )
}
