import { columns, desksPerRoom, layout, maxColumns, order, planningLimit, sides, type Capacity } from '../engine/layout'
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
  const left = columns(capacity.left)
  const right = columns(capacity.right)
  function resize(left: number, right: number) {
    const updated = { ...capacity }
    if (left) updated.left = left
    else delete updated.left
    if (right) updated.right = right
    else delete updated.right
    setCapacity(updated)
  }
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
          <strong>{2 + left + right} rooms across · {floors} floors · {total} desks</strong>
          <span>{assigned} assigned · {total - assigned} open</span>
          {live && <span>{assigned - visitors} staff · {visitors} session visitors</span>}
        </div>
        <div className="wing-plan" aria-hidden="true" style={{ gridTemplateColumns: 'repeat(' + (2 + left + right) + ', 1fr)' }}>
          {Array.from({ length: Math.min(floors, 8) }, (_, floor) => {
            const wide = floor > 0 && floor <= order.length / 2
            return <div key={floor} style={{
              gridColumn: wide ? '1 / -1' : (left + 1) + ' / span 2',
              gridTemplateColumns: 'repeat(' + (wide ? left + 1 : 1) + ', 1fr) 5px repeat(' + (wide ? right + 1 : 1) + ', 1fr)',
            }}>
              {Array.from({ length: wide ? 3 + left + right : 3 }, (_, i) =>
                <i key={i} className={i === (wide ? left + 1 : 1) ? 'shaft' :
                  wide && (i < left || i > left + 2) ? 'wing' : ''} />)}
            </div>
          })}
        </div>
        {floors > 8 && <small>{floors - 8} additional floors below the team floors</small>}
        <div className="wing-title">
          <strong>Building width</strong>
          <button type="button" className="control" disabled={!left && !right}
            onClick={() => resize(0, 0)}>Reset width</button>
        </div>
        <p>Each column adds one room to each of the three main team floors. Existing overflow rooms move in first.</p>
        <div className="wing-controls">
          {sides.map(side => {
            const count = columns(capacity[side])
            const change = (n: number) => side === 'left' ? resize(n, right) : resize(left, n)
            return <div key={side}>
              <strong>{side === 'left' ? 'Left' : 'Right'} wing</strong>
              <div className="team-size" role="group" aria-label={side + ' columns'}>
                <button type="button" disabled={!count} aria-label={'Remove ' + side + ' column'}
                  onClick={() => change(count - 1)}><Icon name="minus" /></button>
                <span>{count}</span>
                <button type="button" disabled={count >= maxColumns} aria-label={'Add ' + side + ' column'}
                  onClick={() => change(count + 1)}><Icon name="plus" /></button>
              </div>
            </div>
          })}
        </div>
        <strong>Minimum rooms per team</strong>
        <p>Each room seats {desksPerRoom}. Extra floors open automatically when a team outgrows its wing.</p>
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
          The lift, top floor and basement keep their layout.</p>
        <button className="control" type="button" disabled={automatic} onClick={() => setCapacity({})}>
          Reset to automatic
        </button>
      </div>
    </section>
  )
}
