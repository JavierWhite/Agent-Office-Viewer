import { type Department, type Agent } from '../types/agent.ts'

export const W = 720
export const FLOOR = 102
export const TOP = 44
const STREET = 28
export const H = TOP + 5 * FLOOR + STREET
export const ROOM = 312
export const LIFT = W / 2
export const LEFT = 24
export const RIGHT = W - LEFT - ROOM
export const seatX = (i: number) => 48 + i * 72
export const floorTop = (floor: number) => TOP + floor * FLOOR
export const aisle = (floor: number) => floorTop(floor) + 92

export interface Point {
  x: number
  y: number
}
export interface Seat extends Point {
  agent: Agent
  floor: number
  index: number
  roomOffset?: number
}
export interface Room extends Point {
  team: Department
  floor: number
  offset: number
}
export interface Building {
  rooms: Room[]
  seats: Seat[]
  links: { parent: Seat; child: Seat }[]
  basement: number
  height: number
}
export type Capacity = Partial<Record<Department, number>>
export const desksPerRoom = 4
// Reserve up to fifteen empty rooms per team beyond the occupied bays.
// A large live roster can still plan ahead. No limit applies to actual seats.
export function planningLimit(occupied: number) {
  return (Math.max(1, Math.ceil(occupied / desksPerRoom)) + 15) * desksPerRoom
}
export const order: Department[] = ['Dev', 'QA', 'Management', 'Security Reviewer', 'Art', 'Research']

// Additional desks extend the same building downward. No sessions are hidden behind a pager.
export function layout(agents: Agent[], planned: Capacity = {}): Building {
  const chief = agents.find((a) => a.rank === 'ceo')
  const seats: Seat[] = chief ? [{ agent: chief, x: RIGHT + 203, y: TOP + 12, index: -1, floor: 0 }] : []
  const rooms: Room[] = []
  const teams = order.map((team) => ({
    team,
    members: agents
      .filter((a) => a !== chief && a.department === team)
      .sort((a, b) => Number(b.rank === 'lead') - Number(a.rank === 'lead')),
  }))
  for (let offset = 0; offset === 0 || teams.some((t) => t.members.length > offset); offset += desksPerRoom) {
    for (const { team, members } of teams) {
      if (offset && members.length <= offset) continue
      const floor = 1 + Math.floor(rooms.length / 2)
      const x = rooms.length % 2 ? RIGHT : LEFT,
        y = floorTop(floor)
      rooms.push({ team, x, y, floor, offset })
      members.slice(offset, offset + desksPerRoom).forEach((agent, i) => {
        seats.push({ agent, index: i, roomOffset: offset, x: x + seatX(i), y: y + 12, floor })
      })
    }
  }
  // Reserve whole bays only after every actual resident has a desk. The
  // manual planning limit applies to empty space, never to observed agents.
  for (const { team, members } of teams) {
    const target = planned[team]
    if (typeof target !== 'number' || !Number.isFinite(target)) continue
    const used = Math.max(1, Math.ceil(members.length / desksPerRoom))
    for (let offset = used * desksPerRoom; offset < Math.min(target, planningLimit(members.length)); offset += desksPerRoom) {
      const floor = 1 + Math.floor(rooms.length / 2)
      rooms.push({ team, offset, floor, x: rooms.length % 2 ? RIGHT : LEFT, y: floorTop(floor) })
    }
  }
  const byId = new Map(seats.map((seat) => [seat.agent.id, seat]))
  const links = seats.flatMap((child) => {
    const parent = byId.get(child.agent.parentAgentId ?? '')
    return parent && parent !== child ? [{ parent, child }] : []
  })
  // Reserve one dedicated level below every department, including overflow desks.
  const basement = 1 + Math.ceil(rooms.length / 2)
  return { rooms, seats, links, basement, height: floorTop(basement + 1) + STREET }
}

export function deskAt(seats: Seat[], point: Point) {
  return seats.find((s) => Math.abs(point.x - s.x) <= 33 && point.y >= s.y + 5 && point.y <= s.y + 70)?.agent
}
