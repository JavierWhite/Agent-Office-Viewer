import { useState } from 'react'
import type { Label } from '../hooks/useAgents'
import { departments, type Agent } from '../types/agent'

function managers(agents: Agent[], id: string) {
  const parents = new Map(agents.map((a) => [a.id, a.parentAgentId]))
  return agents.filter((candidate) => {
    const visited = new Set([id])
    let next: string | undefined = candidate.id
    while (next) {
      if (visited.has(next)) return false
      visited.add(next)
      next = parents.get(next)
    }
    return true
  })
}
export function EditLabel({
  agent,
  agents,
  label,
  save,
}: {
  agent: Agent
  agents: Agent[]
  label?: Label
  save: (id: string, label?: Label) => void
}) {
  const [editing, setEditing] = useState(false)
  if (!editing)
    return (
      <button className="underline" onClick={() => setEditing(true)}>
        Edit office assignment
      </button>
    )
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const department = departments.find((d) => d === data.get('department'))
        const name = String(data.get('name')).trim()
        if (name && department) {
          const rank = String(data.get('rank'))
          const parent = String(data.get('parent'))
          save(agent.id, {
            department,
            name,
            role: String(data.get('role')).trim() || undefined,
            rank: rank === 'ceo' || rank === 'lead' || rank === 'worker' ? rank : undefined,
            parentAgentId: rank === 'ceo' || parent === 'none' ? '' : parent ? parent.slice(3) : undefined,
            tool: String(data.get('tool')).trim() || undefined,
          })
          setEditing(false)
        }
      }}
    >
      <label className="block">
        Name
        <input
          className="chip w-full"
          name="name"
          required
          maxLength={40}
          pattern=".*\S.*"
          defaultValue={agent.name}
        />
      </label>
      <label className="block">
        Department
        <select className="chip w-full" name="department" defaultValue={agent.department}>
          {departments.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      <label className="block">
        Tier
        <select name="rank" className="chip w-full" defaultValue={label?.rank ?? ''}>
          <option value="">From source</option>
          <option value="ceo" disabled={agents.some((a) => a.id !== agent.id && a.rank === 'ceo')}>
            CEO / Orchestrator
          </option>
          <option value="lead">Department lead</option>
          <option value="worker">Worker</option>
        </select>
      </label>
      <label className="block">
        Role
        <input
          name="role"
          className="chip w-full"
          maxLength={40}
          placeholder={agent.role || 'From source'}
          defaultValue={label?.role}
        />
      </label>
      <label className="block">
        Reports to
        <select
          name="parent"
          className="chip w-full"
          defaultValue={
            label?.parentAgentId === undefined
              ? ''
              : label.parentAgentId
                ? 'id:' + label.parentAgentId
                : 'none'
          }
        >
          <option value="">From source</option>
          <option value="none">No manager</option>
          {managers(agents, agent.id).map((m) => (
            <option key={m.id} value={'id:' + m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        Software override
        <input
          name="tool"
          className="chip w-full"
          maxLength={40}
          placeholder="Auto (UE5, Blender…)"
          defaultValue={label?.tool}
        />
      </label>
      <p className="text-xs">Saved in this browser only. Leave software blank for automatic updates.</p>
      <div className="flex gap-4">
        <button className="chip" type="submit">
          Save
        </button>
        <button
          type="button"
          onClick={() => {
            save(agent.id)
            setEditing(false)
          }}
        >
          Reset
        </button>
        <button type="button" onClick={() => setEditing(false)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
