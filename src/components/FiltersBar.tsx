import { useState } from 'react'
import { departments, teamClass, type Agent, type Filters, type ModelType } from '../types/agent'
import { Icon, type IconName } from './Icon'

export const teamIcons = {
  Dev: 'code',
  Management: 'briefcase',
  Art: 'palette',
  QA: 'flask',
  'Security Reviewer': 'shield',
  Research: 'orbit',
} as const
export type ChangeFilter = (patch: Partial<Filters>) => void

export function FiltersBar({
  agents,
  filters,
  change,
}: {
  agents: Agent[]
  filters: Filters
  change: ChangeFilter
}) {
  const [open, setOpen] = useState(false)
  const active = [filters.department !== 'all', !!filters.harness, filters.modelType !== 'all'].filter(Boolean).length
  const harnesses = [...new Set(agents.map((a) => a.harness))].sort()
  if (filters.harness && !harnesses.includes(filters.harness)) harnesses.push(filters.harness)
  function dropdown(
    icon: IconName,
    label: string,
    value: string,
    apply: (v: string) => void,
    children: React.ReactNode,
  ) {
    return (
      <label className={'control dropdown ' + (value && value !== 'all' ? 'applied' : '')}>
        <Icon name={icon} />
        <select aria-label={label} value={value} onChange={(e) => apply(e.target.value)}>
          {children}
        </select>
        <Icon name="down" size={15} />
      </label>
    )
  }
  return (
    <section className="office-filters" aria-label="Filters">
      <div className="filter-reveal">
        <button type="button" aria-expanded={open} aria-controls="team-options" onClick={() => setOpen(!open)}>
          <Icon name="filter" size={16} />{active ? 'Filters (' + active + ')' : 'Filter agents'}
          <Icon name="down" size={15} />
        </button>
        {active > 0 && <button type="button" onClick={() => change({ department: 'all', harness: '', modelType: 'all' })}>
          Clear filters
        </button>}
      </div>
      <div id="team-options" className={'filters' + (open ? ' shown' : '')}>
        <div className="teams">
          <button
            className="control"
            aria-pressed={filters.department === 'all'}
            onClick={() => change({ department: 'all' })}
          >
            <Icon name="group" />
            All agents
          </button>
          {departments.map((department) => (
            <button
              className="control"
              key={department}
              aria-pressed={filters.department === department}
              onClick={() => change({ department })}
            >
              <span className={'team-icon ' + teamClass(department)}>
                <Icon name={teamIcons[department]} size={15} />
              </span>
              {department}
            </button>
          ))}
        </div>
        <div className="types">
          {dropdown(
            'terminal',
            'Harness',
            filters.harness,
            (harness) => change({ harness }),
            <>
              <option value="">All harnesses</option>
              {harnesses.map((h) => (
                <option key={h}>{h}</option>
              ))}
            </>,
          )}
          {dropdown(
            'chip',
            'Model type',
            filters.modelType,
            (value) => change({ modelType: value as ModelType }),
            <>
              <option value="all">All models</option>
              <option value="local">Local</option>
              <option value="cloud">Cloud</option>
              {(filters.modelType === 'unknown' || agents.some((a) => a.modelType === 'unknown')) && (
                <option value="unknown">Unknown</option>
              )}
            </>,
          )}
        </div>
      </div>
    </section>
  )
}
