import type { Agent } from '../types/agent'
import type { Inspect } from './AgentDetailPanel'
import { Portrait } from './Portrait'
import { Status } from './Status'

export function AgentList({
  agents,
  inspect,
  show = 'harness',
}: {
  agents: Agent[]
  inspect: Inspect
  show?: 'harness' | 'department' | 'model'
}) {
  return (
    <div className="agent-list">
      {agents.map((agent) => (
        <button className="agent-row" key={agent.id} onClick={() => inspect(agent)}>
          <Portrait agent={agent} />
          <span className="min-w-0">
            <strong className="block truncate">{agent.name}</strong>
            <small className="block truncate">
              {show === 'harness' && agent.role
                ? (agent.voice || !agent.updatedAt ? '' : agent.department + ' · ') + agent.role + ' · ' + agent.harness
                : show === 'model' && !agent.voice && agent.updatedAt && agent.role
                  ? agent.role + ' · ' + agent.harness
                  : show === 'department'
                  ? agent.department + ' · ' + agent.model
                  : agent[show]}
            </small>
          </span>
          {agent.chatting || agent.visitLead ? <span className="status waiting"><i />Meeting</span> : <Status value={agent.status} runtime={agent.runtimeStatus} />}
        </button>
      ))}
      {!agents.length && <p className="p-5 text-center">No agents in this group</p>}
    </div>
  )
}
