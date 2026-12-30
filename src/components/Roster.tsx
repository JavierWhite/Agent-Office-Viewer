import { useState, type ReactNode } from 'react'
import { activityOf } from '../engine/agentStatus'
import { initialFilters, type Agent } from '../types/agent'
import type { Inspect } from './AgentDetailPanel'
import type { ChangeFilter } from './FiltersBar'
import { Icon } from './Icon'
import { AgentList } from './AgentList'

interface Props {
  visible: Agent[]
  total: number
  inspect: Inspect
  search: string
  change: ChangeFilter
  actions?: ReactNode
}

export function Roster({ visible, total, inspect, search, change, actions }: Props) {
  const [editing, edit] = useState(Boolean(search))
  function close() {
    edit(false)
    change({ search: '' })
  }
  const priority = { working: 0, meeting: 1, waiting: 2, error: 3, idle: 4 }
  const ordered = visible.toSorted((a, b) => priority[activityOf(a)] - priority[activityOf(b)])
  return (
    <aside className="roster panel">
      <div className="panel-head">
        {editing ? (
          <>
            <input
              autoFocus
              type="search"
              placeholder="Search agents, skills…"
              aria-label="Search agents"
              value={search}
              onChange={(e) => change({ search: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Escape') close()
              }}
            />
            <button className="icon-btn" aria-label="Close search" onClick={close}>
              <Icon name="close" />
            </button>
          </>
        ) : (
          <>
            <h2>
              <Icon name="group" size={22} />
              Agents <span className="count">{visible.length}</span>
            </h2>
            <button className="icon-btn" aria-label="Search agents" onClick={() => edit(true)}>
              <Icon name="search" size={21} />
            </button>
          </>
        )}
      </div>
      {actions}
      {visible.length ? (
        <AgentList agents={ordered} inspect={inspect} />
      ) : (
        <div className="p-6 text-center">
          <p>{total ? 'No matching agents' : 'No agents connected'}</p>
          {total > 0 && (
            <button
              className="control mt-3"
              onClick={() => {
                edit(false)
                change(initialFilters)
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      <div className="roster-foot" aria-live="polite">
        Showing {visible.length} of {total} {total === 1 ? 'agent' : 'agents'}
      </div>
    </aside>
  )
}
