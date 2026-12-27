import { test } from 'node:test'
import assert from 'node:assert/strict'
import { layout, H, W, TOP, FLOOR, LIFT, aisle, floorTop } from '../src/engine/layout.ts'
import { hitTest, Activity } from '../src/engine/activity.ts'
import { fit, move, home, world, minZoom, maxZoom, gesture } from '../src/engine/camera.ts'
import { sampleAgents } from '../src/data/agents.ts'
import { departments, type AgentStatus } from '../src/types/agent.ts'

test('one building has all six teams, a corner office and unique desks', () => {
  const building = layout(sampleAgents)
  assert.equal(building.height, H)
  assert.deepEqual(new Set(building.rooms.map((r) => r.team)), new Set(departments))
  const [chief, ...staff] = building.seats
  assert.equal(chief.agent.name, 'Atlas')
  assert.ok(chief.x > LIFT && chief.floor === 0)
  const leads = staff.filter((s) => s.agent.parentAgentId === chief.agent.id)
  assert.deepEqual(
    leads.map((s) => s.agent.name),
    ['Forge', 'Fern', 'Helm', 'Reef', 'Pixel', 'Lyra'],
  )
  for (const lead of leads) {
    assert.equal(lead.index, 0)
    assert.equal(
      staff.filter(
        (s) => s.agent.parentAgentId === lead.agent.id && s.agent.department === lead.agent.department,
      ).length,
      3,
    )
  }
  assert.equal(new Set(building.seats.map((s) => s.x + ',' + s.y)).size, 25)
})
test('extra workers add floors without moving other teams or hiding sessions', () => {
  const more = Array.from({ length: 9 }, (_, i) => ({ ...sampleAgents[2], id: 'extra' + i }))
  const building = layout([...sampleAgents, ...more])
  assert.equal(building.height, H + FLOOR * 2)
  assert.equal(building.seats.length, 34)
  assert.equal(new Set(building.seats.map((s) => s.x + ',' + s.y)).size, 34)
  assert.deepEqual(building.seats.slice(0, 25), layout(sampleAgents).seats)
  assert.equal(layout([]).rooms.length, 6)
})
test('the basement stays below all departments, including a half-full overflow floor', () => {
  for (const extras of [0, 1, 5, 9]) {
    const visitors = Array.from({ length: extras }, (_, i) => ({ ...sampleAgents[2], id: 'extra' + i }))
    const building = layout([...sampleAgents, ...visitors])
    assert.equal(building.basement, Math.max(...building.rooms.map((room) => room.floor)) + 1)
    assert.equal(floorTop(building.basement + 1), building.height - 28)
    assert.ok(building.seats.every((s) => s.floor < building.basement))
    const actors = new Activity().sync(building)
    assert.equal(hitTest(building, actors, { x: 100, y: floorTop(building.basement) + 44 }), undefined)
  }
})
test('nameplates, vacant desks, conversation partners and cafe visitors are selectable', () => {
  const building = layout(sampleAgents)
  const actors = new Activity().sync(building)
  for (const { agent, x, y } of building.seats) {
    assert.equal(hitTest(building, actors, { x, y: y + 14 }), agent)
    assert.equal(hitTest(building, actors, { x: x - 7, y: y + 38 }), agent)
  }
  for (const a of actors.filter((a) => a.action === 'coffee' || a.action === 'talking')) {
    assert.equal(hitTest(building, actors, { x: a.x, y: a.y - 20 }), a.seat.agent)
    if (a.action === 'coffee') {
      assert.ok(a.x < LIFT && a.y < TOP + FLOOR)
      assert.equal(hitTest(building, actors, { x: a.x, y: a.y - 44 }), a.seat.agent)
    } else assert.equal(a.manager, a.seat.agent.parentAgentId)
  }
  assert.equal(hitTest(building, actors, { x: 60, y: 12 }), undefined)
})
test('a waiting worker roams between floors and keeps moving across live refreshes', () => {
  const activity = new Activity()
  const agents = [sampleAgents.find((a) => a.id === 'iris')!]
  const [walker] = activity.sync(layout(agents))
  const floors = new Set<number>()
  let riding = false
  for (let i = 0; i < 600; i++) {
    if (i % 50 === 0) activity.sync(layout(agents))
    activity.advance(0.1)
    if (walker.action === 'riding') {
      assert.equal(walker.x, LIFT)
      riding = true
    } else floors.add(walker.y)
  }
  assert.ok(riding && floors.size > 1)
})
test('status can change during a lift ride, a manager visit and a coffee break', () => {
  const activity = new Activity()
  const change = (status: AgentStatus) =>
    activity.sync(layout([sampleAgents[0], { ...sampleAgents[3], status, parentAgentId: 'atlas' }]))[1]
  assert.equal(change('working').action, 'typing')
  const agent = change('idle')
  for (let i = 0; i < 120 && agent.action !== 'riding'; i++) activity.advance(0.1)
  assert.equal(agent.action, 'riding')
  const here = agent.y
  assert.equal(change('error').y, here)
  for (let i = 0; i < 180; i++) activity.advance(0.1)
  assert.equal(agent.manager, 'atlas')
  assert.equal(agent.action, 'talking')
  assert.ok(agent.y < aisle(0))
  change('idle')
  for (let i = 0; i < 180; i++) activity.advance(0.1)
  assert.equal(agent.action, 'coffee')
  change('working')
  for (let i = 0; i < 180; i++) activity.advance(0.1)
  assert.equal(agent.action, 'typing')
  assert.equal(agent.y, aisle(1))
})
test('a full cafe rotates breaks without stacking idle agents on one stool', () => {
  const team = sampleAgents.map((agent) => ({ ...agent, status: 'idle' as const }))
  const activity = new Activity()
  const actors = activity.sync(layout(team))
  const atBar = () => actors.filter((a) => a.y < aisle(0) && a.x < LIFT)
  const first = atBar().map((a) => a.seat.agent.id)
  assert.equal(first.length, 5)
  assert.equal(new Set(actors.map((a) => a.x + ',' + a.y)).size, actors.length)
  for (let i = 0; i < 550; i++) activity.advance(0.1)
  assert.equal(atBar().length, 5)
  assert.ok(atBar().every((a) => !first.includes(a.seat.agent.id)))
})
test('zoom keeps the pixel under the pointer, pans and clamps, and fits tall buildings', () => {
  const p = { x: 0.23, y: -0.36 }
  const c = move(home, 2.5, p)
  assert.deepEqual(world(c, p, H), world(home, p, H))
  const to = { x: 0.18, y: -0.25 }
  const next = move(c, c.zoom, p, to)
  const target = world(next, to, H)
  assert.ok(Math.abs(target.x - world(home, p, H).x) < 1e-7)
  assert.ok(Math.abs(target.y - world(home, p, H).y) < 1e-7)
  assert.equal(move(home, 20, p).zoom, maxZoom)
  assert.equal(move(home, 0.01, p).zoom, minZoom)
  assert.ok(move(c, c.zoom, p, { x: 99, y: -99 }).x < 1)
  assert.deepEqual(fit({ width: W, height: H }, H * 2), { width: W / 2, height: H })
  assert.deepEqual(
    gesture(
      new Map([
        [0, { x: 0, y: 0 }],
        [1, { x: 6, y: 8 }],
      ]),
    ),
    { center: { x: 3, y: 4 }, distance: 10 },
  )
})
