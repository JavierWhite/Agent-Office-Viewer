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
  width: number
  left: number
}
export const sides = ['left', 'right'] as const
export const maxColumns = 2
export type Capacity = Partial<Record<Department | typeof sides[number], number>>
export const columns = (value = 0) => Number.isInteger(value) && value >= 0 && value <= maxColumns ? value : 0
export function floorColumns(b: Building, floor: number) {
  const start = floor > 0 && floor <= order.length / 2 ? b.left : 0
  const end = floor > 0 && floor <= order.length / 2 ? b.width + b.left - W : 0
  const xs = []
  for (let x = LEFT + start; x <= LEFT; x += ROOM) xs.push(x)
  for (let x = RIGHT; x <= RIGHT + end; x += ROOM) xs.push(x)
  return xs
}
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
  // Keep the executive floor, central rooms and lift in their original coordinates.
  // A wing takes occupied overflow first, then absorbs existing reservations.
  const left = columns(planned.left)
  const right = columns(planned.right)
  const coreRows = order.length / 2
  const add = ({ team, members }: typeof teams[number], offset: number, floor: number, x: number) => {
    const y = floorTop(floor)
    rooms.push({ team, x, y, floor, offset })
    members.slice(offset, offset + desksPerRoom).forEach((agent, index) => {
      seats.push({ agent, index, roomOffset: offset, x: x + seatX(index), y: y + 12, floor })
    })
  }
  const spans = teams.map((_, i) => 1 + (i % 2 ? right : left))
  for (let col = 0; col <= Math.max(left, right); col++) {
    teams.forEach((team, i) => {
      if (col >= spans[i]) return
      const x = i % 2 ? RIGHT + col * ROOM : LEFT - col * ROOM
      add(team, col * desksPerRoom, 1 + Math.floor(i / 2), x)
    })
  }
  let overflow = 0
  const extend = (team: typeof teams[number], offset: number) => {
    add(team, offset, 1 + coreRows + Math.floor(overflow / 2), overflow % 2 ? RIGHT : LEFT)
    overflow++
  }
  for (let offset = desksPerRoom; teams.some(t => t.members.length > offset); offset += desksPerRoom) {
    teams.forEach((team, i) => {
      if (offset >= spans[i] * desksPerRoom && team.members.length > offset) extend(team, offset)
    })
  }
  // Place empty reservations last so they cannot displace a live desk.
  teams.forEach((team, i) => {
    const target = planned[team.team]
    if (typeof target !== 'number' || !Number.isFinite(target)) return
    const used = Math.max(spans[i], Math.ceil(team.members.length / desksPerRoom))
    const limit = Math.min(target, planningLimit(team.members.length))
    for (let offset = used * desksPerRoom; offset < limit; offset += desksPerRoom) extend(team, offset)
  })
  const byId = new Map(seats.map((seat) => [seat.agent.id, seat]))
  const links = seats.flatMap((child) => {
    const parent = byId.get(child.agent.parentAgentId ?? '')
    return parent && parent !== child ? [{ parent, child }] : []
  })
  // Reserve one dedicated level below every department, including overflow desks.
  const basement = 1 + coreRows + Math.ceil(overflow / 2)
  return {
    rooms, seats, links, basement, height: floorTop(basement + 1) + STREET,
    width: W + (left + right) * ROOM, left: left ? -left * ROOM : 0,
  }
}

export function deskAt(seats: Seat[], point: Point) {
  return seats.find((s) => Math.abs(point.x - s.x) <= 33 && point.y >= s.y + 5 && point.y <= s.y + 70)?.agent
}
