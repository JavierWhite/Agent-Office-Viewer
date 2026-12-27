import { desksPerRoom, layout, planningLimit, order, type Capacity } from '../engine/layout'
import { storey } from '../engine/world/space'
import type { Agent, Department } from '../types/agent'
import { Icon } from './Icon'

interface Props {
  agents: Agent[]
  live: boolean
  capacity: Capacity
  setCapacity: (value: Capacity) => void
}

export function BuildingCapacity({ agents, live, capacity, setCapacity }: Props) {
  const building = layout(agents, capacity)
  const floors = building.basement + 1
  const total = building.rooms.length * desksPerRoom + 1
  const assigned = building.seats.length
  const visitors = live ? agents.filter(a => !a.id.startsWith('office:')).length : 0
  const automatic = !Object.keys(capacity).length
  function adjust(team: Department, count: number) {
    const updated = { ...capacity }
    if (count <= desksPerRoom) delete updated[team]
    else updated[team] = count
    setCapacity(updated)
  }
  return (
    <section className="panel capacity" aria-labelledby="capacity-title">
      <div className="panel-head">
        <h2 id="capacity-title">Building size</h2>
        <span>{live ? 'Live' : 'Demo'}</span>
      </div>
      <div className="capacity-summary">
        <div className="capacity-counts" aria-live="polite">
          <strong>{floors} floors · {total} desks</strong>
          <span>{assigned} assigned · {total - assigned} open</span>
          {live && <span>{assigned - visitors} staff · {visitors} session visitors</span>}
        </div>
        <p>Set minimum rooms per team. Each seats {desksPerRoom}. More rooms open automatically as people join.</p>
      </div>
      {order.map(team => {
        const occupied = building.seats.filter(s => s.floor > 0 && s.agent.department === team).length
        const desks = building.rooms.filter(r => r.team === team).length * desksPerRoom
        const limit = planningLimit(occupied)
        const minimum = capacity[team] ?? 0
        const effective = Math.min(minimum, limit)
        const add = desks >= limit ? 'All 15 extra rooms reserved for ' + team : 'Add a room for ' + team
        const release = 'Reduce minimum rooms for ' + team
        return <div key={team} className="capacity-row">
          <div>
            <strong>{team}</strong>
            <small>{occupied} of {desks} assigned</small>
            {minimum > limit && <small>15 spare rooms · limit reached</small>}
          </div>
          <div className="team-size" role="group" aria-label={team + ' minimum rooms'}>
            <button type="button" disabled={!minimum} title={release} aria-label={release}
              onClick={() => adjust(team, effective - desksPerRoom)}><Icon name="minus" /></button>
            <span>{effective ? Math.ceil(effective / desksPerRoom) : 'Auto'}</span>
            <button type="button" disabled={desks >= limit} title={add} aria-label={add}
              onClick={() => adjust(team, desks + desksPerRoom)}><Icon name="plus" /></button>
          </div>
        </div>
      })}
      <div className="capacity-summary">
        <p>{building.basement - 1} team floors · {Number((floors * storey).toFixed(1))} m including top and basement.
          The lift, width, top floor and basement layout stay fixed.</p>
        <button className="control" type="button" disabled={automatic} onClick={() => setCapacity({})}>
          Reset to automatic
        </button>
      </div>
    </section>
  )
}
