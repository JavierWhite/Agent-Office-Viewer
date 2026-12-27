import { teamClass, type Agent } from '../types/agent'
import type { Inspect } from './AgentDetailPanel'
import { Portrait } from './Portrait'
import { Status } from './Status'

interface Branch {
  agent: Agent
  children: Branch[]
}

// Malformed or partial live trees still show every session once.
function forest(agents: Agent[]) {
  const ids = new Set(agents.map((a) => a.id))
  const children = new Map<string, Agent[]>()
  for (const agent of agents) {
    const id = agent.parentAgentId
    if (!id || !ids.has(id)) continue
    const group = children.get(id) ?? []
    group.push(agent)
    children.set(id, group)
  }
  const seen = new Set<string>()
  function visit(agent: Agent): Branch {
    seen.add(agent.id)
    const branch: Branch = { agent, children: [] }
    for (const child of children.get(agent.id) ?? [])
      if (!seen.has(child.id)) branch.children.push(visit(child))
    return branch
  }
  const roots = agents.filter((a) => !a.parentAgentId || !ids.has(a.parentAgentId)).map(visit)
  for (const a of agents) if (!seen.has(a.id)) roots.push(visit(a))
  return roots
}

export function Hierarchy({
  agents,
  inspect,
  selected,
}: {
  agents: Agent[]
  inspect: Inspect
  selected?: string
}) {
  const trees = forest(agents)
  function node({ agent, children }: Branch, level: number) {
    return (
      <li key={agent.id} className={'branch ' + teamClass(agent.department)}>
        <button className="org-card" onClick={() => inspect(agent)} aria-pressed={selected === agent.id}>
          <Portrait size={level === 0 ? 50 : level === 1 ? 42 : 34} agent={agent} />
          <span>
            <strong>{agent.name}</strong>
            <small>{agent.role || agent.department}</small>
          </span>
          <Status value={agent.status} runtime={agent.runtimeStatus} />
        </button>
        {children.length > 0 && (
          <ul className={level === 0 ? 'org-leads' + (children.length > 6 ? ' crowded' : '') : 'org-staff'}>
            {children.map((c) => node(c, level + 1))}
          </ul>
        )}
      </li>
    )
  }
  return (
    <section className="hierarchy" aria-label="Reporting hierarchy">
      {trees.length ? (
        <ul className={'org-roots' + (trees.length > 1 ? ' multiple' : '')}>
          {trees.map((t) => node(t, 0))}
        </ul>
      ) : (
        <div className="panel p-6">No agents connected</div>
      )}
    </section>
  )
}
