import type { Agent, AgentStatus } from '../types/agent.ts'
import { aisle, deskAt, seatX, LEFT, RIGHT, ROOM, LIFT, type Building, type Point, type Seat } from './layout.ts'

export type Action = 'resting' | 'typing' | 'walking' | 'riding' | 'coffee' | 'talking' | 'waiting'
export interface Actor extends Point {
  seat: Seat
  action: Action
  facing: number
  manager?: string
}
interface Walker extends Actor {
  trip: number
  rest: number
  status: AgentStatus
  destination: Point
}
export function hitTarget(building: Building, actors: Actor[], point: Point) {
  // The monitor belongs to its desk even when someone walks in front of it.
  const monitor = building.seats.find(
    ({ x, y }) => point.x >= x + 3 && point.x <= x + 25 && point.y >= y + 33 && point.y <= y + 48,
  )
  if (monitor) return { agent: monitor.agent, screen: true }
  const agent =
    actors.findLast((a) => {
      if (a.action === 'typing' || a.action === 'resting') return false
      const cafe = a.action === 'coffee' && a.y < aisle(0) && a.x < LIFT
      return (
        Math.abs(a.x - point.x) <= (cafe ? 20 : 14) &&
        point.y >= a.y - (cafe ? 49 : a.action === 'talking' ? 47 : 37) &&
        point.y <= a.y + 2
      )
    })?.seat.agent ?? deskAt(building.seats, point)
  return agent ? { agent, screen: false } : undefined
}
export function hitTest(building: Building, actors: Actor[], point: Point): Agent | undefined {
  return hitTarget(building, actors, point)?.agent
}

function managerOf(seat: Seat, seats: Seat[]) {
  const other = seats.filter((s) => s !== seat && s.agent.status !== 'error')
  return (
    other.find((s) => s.agent.id === seat.agent.parentAgentId) ??
    other.find((s) => s.agent.rank === 'lead' && s.agent.department === seat.agent.department) ??
    other.find((s) => s.agent.rank === 'ceo') ??
    other.find((s) => s.agent.department === 'Management' && s.agent.status === 'working')
  )
}
function deskPoint(s: Seat) {
  return { x: s.x - 7, y: aisle(s.floor) }
}
const stools = 5
function breaksFor(building: Building, round: number, reserved: Set<string>) {
  const idle = building.seats.filter((s) => s.agent.status === 'idle' && !reserved.has(s.agent.id))
  const chatting = idle.filter((s) => s.agent.chatting)
  const others = idle
    .filter((s) => !s.agent.chatting)
    .sort(
      (a, b) =>
        Number(!!a.agent.voice && a.agent.rank !== 'worker') -
        Number(!!b.agent.voice && b.agent.rank !== 'worker'),
    )
  const seats = new Map<string, Point>()
  const slots = chatting.length ? [0, 3, 4] : [0, 1, 2, 3, 4]
  for (const [i, s] of chatting.entries()) seats.set(s.agent.id, { x: LEFT + 147 + i * 43, y: aisle(0) - 13 })
  for (const [i, s] of others.entries()) {
    const slot = slots[(i + round * stools) % others.length]
    seats.set(s.agent.id, slot !== undefined ? { x: LEFT + 104 + slot * 43, y: aisle(0) - 13 } : deskPoint(s))
  }
  return seats
}

// Only rostered management specialists make rounds. An explicit handoff
// takes priority over walk-ins, but never interrupts a meeting or an error.
function leadVisits(seats: Seat[], hosts: Set<string>, round: number) {
  const visits = new Map<string, Seat>()
  const staff = seats.filter(({ agent: a }) => a.id.startsWith('office:') &&
    a.department === 'Management' && a.rank === 'worker' && !hosts.has(a.id) &&
    !a.chatting && a.status !== 'error')
  if (!staff.length) return visits
  const leads = seats.filter(({ agent: a }) => a.id.startsWith('office:') &&
    a.rank === 'lead' && !a.chatting && a.status !== 'error')
  const reserved = new Set(hosts)
  for (const { agent } of staff) {
    if (!agent.visitLead) continue
    const lead = leads.find(s => s.agent.id === agent.visitLead)
    if (lead) {
      visits.set(agent.id, lead)
      reserved.add(lead.agent.id)
    }
  }
  const idle = staff.filter(({ agent }) => agent.status === 'idle' && !agent.visitLead)
  if (!idle.length) return visits

  // Pending teams get two extra turns and active teams get one. Walk the
  // entire route so quiet leads also see someone, even on a reduced roster.
  const open = leads.filter(({ agent }) => agent.department !== 'Management' && !reserved.has(agent.id))
  const has = (status: AgentStatus) => (lead: Seat) => seats.some(({ agent }) =>
    agent.id.startsWith('office:') && agent.department === lead.agent.department && agent.status === status)
  const pending = open.filter(has('waiting'))
  const route = [...pending, ...open.filter(has('working')), ...pending, ...open]
  let count = 0
  // Rotate the staff in the opposite direction so they change partners as
  // well as covering a new department each round.
  const first = idle.length - round % idle.length
  for (let i = 0; i < route.length && count < idle.length; i++) {
    const lead = route[(round + i) % route.length]
    if (reserved.has(lead.agent.id)) continue
    visits.set(idle[(first + count) % idle.length].agent.id, lead)
    count++
    reserved.add(lead.agent.id)
  }
  return visits
}

function roam(s: Seat, trip: number, building: Building): Point {
  const seed = s.agent.id.split('').reduce((n, c) => n + c.charCodeAt(0), 0)
  const room = building.rooms[(seed + trip * 5) % building.rooms.length]
  const floor = trip % 3 === 0 ? s.floor : room.floor
  const origin = trip % 3 === 0 ? (s.index < 0 ? RIGHT : s.x - seatX(s.index)) : room.x
  return { x: origin + 25 + ((seed * 17 + trip * 67) % (ROOM - 52)), y: aisle(floor) }
}
function approach(n: number, target: number, step: number) {
  return n + Math.sign(target - n) * Math.min(Math.abs(target - n), step)
}
// Hold a world position per session across polling and status transitions.
// The only vertical route between aisles runs through the glass lift.
export class Activity {
  private state = new Map<string, Walker>()
  private actors: Walker[] = []
  private building!: Building
  private breakClock = 0
  private round = 0
  private hosts = new Set<string>()
  private meetings = new Set<string>()
  private rotate = false
  sync(building: Building) {
    this.building = building
    const next = new Map<string, Walker>()
    const managers = new Map<string, Seat>()
    const hosts = new Set<string>()
    for (const seat of building.seats) {
      if (seat.agent.status !== 'error') continue
      const boss = managerOf(seat, building.seats)
      if (boss) {
        hosts.add(boss.agent.id)
        managers.set(seat.agent.id, boss)
      }
    }
    const rounds = leadVisits(building.seats, hosts, this.round)
    const reserved = new Set(rounds.keys())
    for (const [id, lead] of rounds) {
      managers.set(id, lead)
      reserved.add(lead.agent.id)
      hosts.add(lead.agent.id)
    }
    const breaks = breaksFor(building, this.round, reserved)
    this.meetings = reserved
    const visitors = new Map<string, number>()
    for (const seat of building.seats) {
      const { id, status } = seat.agent
      const prev = this.state.get(id)
      const manager = managers.get(id)
      const boss = manager?.agent.id
      const trip = prev?.trip ?? 0
      let target = breaks.get(id) ?? deskPoint(seat)
      if (status === 'waiting' && !hosts.has(id) && !manager) target = roam(seat, trip, building)
      if (status === 'error' || manager) {
        const slot = visitors.get(boss ?? '') ?? 0
        visitors.set(boss ?? '', slot + 1)
        if (manager && boss) {
          const meeting = breaks.get(boss) ?? deskPoint(manager)
          const cafe = meeting.y < aisle(0)
          const side = manager.index === 3 || (cafe && meeting.x > LEFT + 200) ? -1 : 1
          const offset = cafe ? 22 : 43
          const x = meeting.x + (offset + Math.floor(slot / 2) * 22) * side * (slot % 2 ? -1 : 1)
          const origin = cafe ? LEFT : manager.index < 0 ? RIGHT : manager.x - seatX(manager.index)
          target = {
            x: Math.min(origin + ROOM - 16, Math.max(origin + 16, x)),
            y: aisle(cafe ? 0 : manager.floor) - 2,
          }
        } else target = { x: RIGHT + 35 + (slot % 6) * 26, y: aisle(0) }
      }
      const start = (status === 'idle' && !manager) || status === 'error' ? target : deskPoint(seat)
      const actor: Walker = prev ?? {
        ...start,
        seat,
        status,
        action: 'waiting',
        facing: 1,
        destination: target,
        trip,
        rest: 0,
      }
      if (actor.y > aisle(building.basement - 1) || actor.x < building.left ||
          actor.x > building.left + building.width) Object.assign(actor, start)
      if (actor.status !== status) actor.rest = 0
      Object.assign(actor, { seat, status, destination: target, manager: boss })
      next.set(id, actor)
    }
    this.hosts = hosts
    this.rotate = breaks.size > stools || rounds.size > 0
    this.state = next
    this.actors = Array.from(next.values())
    return this.advance(0)
  }
  advance(seconds: number): Actor[] {
    if (this.rotate) {
      this.breakClock += seconds
      if (this.breakClock > Math.max(30, this.building.height / 82 + 18)) {
        this.breakClock = 0
        this.round++
        this.sync(this.building)
      }
    }
    for (const a of this.actors) {
      const goal = a.destination
      const meeting = a.seat.agent.chatting || this.meetings.has(a.seat.agent.id)
      const speed = meeting ? 4 : a.seat.agent.voice && a.status === 'working' ? 2.5 : 1
      const step = seconds * 46 * speed
      if (Math.abs(goal.y - a.y) > 18 || (a.action === 'riding' && goal.y !== a.y)) {
        if (a.x !== LIFT) {
          a.action = 'walking'
          a.facing = Math.sign(LIFT - a.x)
          a.x = approach(a.x, LIFT, step)
        } else {
          a.action = 'riding'
          a.y = approach(a.y, goal.y, seconds * 82 * speed)
        }
      } else if (a.x !== goal.x || a.y !== goal.y) {
        a.action = 'walking'
        a.facing = Math.sign(goal.x - a.x) || a.facing
        a.x = approach(a.x, goal.x, step)
        a.y = approach(a.y, goal.y, step)
      } else if (a.manager) {
        const host = this.state.get(a.manager)
        const settled = host && (a.status === 'error' || (host.action !== 'walking' && host.action !== 'riding'))
        a.action = settled && Math.abs(host.y - a.y) < 18 && Math.abs(host.x - a.x) < 80
          ? 'talking' : 'waiting'
        a.facing = host && host.x < a.x ? -1 : 1
      } else {
        switch (a.status) {
          case 'working':
            a.action = 'typing'
            break
          case 'idle':
            a.action = a.y === aisle(a.seat.floor) && a.x === a.seat.x - 7 ? 'resting' : 'coffee'
            a.facing = a.x > LEFT + 175 ? -1 : 1
            break
          case 'error':
            a.action = 'waiting'
            break
          case 'waiting':
            a.action = 'waiting'
            if (this.hosts.has(a.seat.agent.id)) break
            a.rest += seconds
            if (a.rest > 1.5) {
              a.rest = 0
              a.destination = roam(a.seat, ++a.trip, this.building)
            }
        }
      }
    }
    return this.actors
  }
}
