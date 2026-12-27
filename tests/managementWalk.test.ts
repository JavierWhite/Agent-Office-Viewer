import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sampleAgents } from '../src/data/agents.ts'
import { defaults, staffing } from '../src/data/crew.ts'
import { type Actor, Activity } from '../src/engine/activity.ts'
import { aisle, layout, LIFT } from '../src/engine/layout.ts'
import { placement } from '../src/engine/world/space.ts'
import type { Agent } from '../src/types/agent.ts'

function resident(name: string, overrides: Partial<Agent> = {}): Agent {
  return { ...defaults.find(a => a.id === 'office:' + name)!, ...overrides }
}
function actor(actors: Actor[], name: string) {
  return actors.find(a => a.seat.agent.id === 'office:' + name)!
}
function step(activity: Activity, seconds: number) {
  for (let i = 0; i < seconds * 10; i++) activity.advance(.1)
}

test('idle management reaches distinct leads by lift, talks on arrival and rotates during polling', () => {
  const activity = new Activity()
  const actors = activity.sync(layout(defaults))
  const specialists = ['echo', 'scout', 'pip'].map(name => actor(actors, name))
  const leads = new Set<string>()
  const visits = new Map(specialists.map(a => [a, new Set<string>()]))
  let riding = false
  for (let tick = 0; tick < 1000; tick++) {
    if (tick % 15 === 0) activity.sync(layout(structuredClone(defaults)))
    activity.advance(.1)
    assert.equal(new Set(specialists.map(a => a.manager)).size, specialists.length)
    for (const visitor of specialists) {
      assert.equal(visitor.seat.agent.status, 'idle')
      assert.equal(visitor.seat.agent.chatting, undefined)
      if (visitor.action === 'riding') {
        riding = true
        assert.equal(visitor.x, LIFT)
        assert.equal(placement(visitor).x, 0)
      }
      if (visitor.action !== 'talking') continue
      const host = actors.find(a => a.seat.agent.id === visitor.manager)!
      assert.equal(host.seat.agent.rank, 'lead')
      assert.equal(host.action, 'resting')
      assert.equal(visitor.y, aisle(host.seat.floor) - 2)
      assert.equal(visitor.facing, Math.sign(host.x - visitor.x))
      assert.equal(placement(visitor).y, placement(host).y)
      leads.add(host.seat.agent.id)
      visits.get(visitor)!.add(host.seat.agent.id)
    }
  }
  assert.ok(riding)
  assert.equal(leads.size, 5)
  assert.ok([...visits.values()].every(set => set.size >= 2))
  assert.equal(actor(actors, 'atlas').manager, undefined)
  assert.equal(actor(actors, 'helm').manager, undefined)
})

test('one available specialist favors pending and active teams while still reaching quiet leads', () => {
  const activity = new Activity()
  const actors = activity.sync(layout([
    resident('echo'), resident('forge'), resident('pixel'), resident('lyra'),
    resident('luna', { status: 'working' }), resident('vega', { status: 'waiting' }),
  ]))
  const manager = actor(actors, 'echo')
  const rounds: string[] = []
  for (let i = 0; i < 6; i++) {
    step(activity, 8)
    assert.equal(manager.action, 'talking')
    rounds.push(manager.manager!)
    step(activity, 23)
  }
  assert.equal(rounds[0], 'office:lyra')
  assert.equal(rounds.filter(name => name === 'office:lyra').length, 3)
  assert.equal(rounds.filter(name => name === 'office:pixel').length, 2)
  assert.equal(rounds.filter(name => name === 'office:forge').length, 1)
})

test('an explicit handoff routes a working specialist to the requested lead until the handoff ends', () => {
  const activity = new Activity()
  const team = staffing({
    id: 'task', title: 'Release review', started: 1, status: 'running', events: [],
    checkIn: { manager: 'office:echo', lead: 'office:lyra' },
  })
  const actors = activity.sync(layout(team))
  const echo = actor(actors, 'echo')
  assert.equal(echo.action, 'walking')
  assert.equal(echo.manager, 'office:lyra')
  step(activity, 4)
  assert.equal(echo.action, 'talking')
  assert.equal(echo.seat.agent.status, 'working')
  assert.equal(actors.filter(a => a.manager === echo.manager).length, 1)
  step(activity, 31)
  assert.equal(echo.manager, 'office:lyra')
  assert.equal(echo.action, 'talking')
  activity.sync(layout(staffing(undefined, 'office:echo')))
  assert.equal(echo.manager, undefined)
  step(activity, 8)
  assert.equal(echo.action, 'typing')
  assert.equal(echo.y, aisle(echo.seat.floor))
})

test('errors, chat, unavailable leads and visitors are excluded from routine visits', () => {
  const activity = new Activity()
  const actors = activity.sync(layout([
    resident('echo', { status: 'error', visitLead: 'office:forge' }), resident('helm'),
    resident('scout', { chatting: true }), resident('pip'), resident('forge', { chatting: true }),
    resident('pixel'), resident('luna', { status: 'error' }), resident('lyra'),
    { ...resident('echo', { visitLead: 'office:lyra' }), id: 'session:visitor' },
  ]))
  step(activity, 8)
  assert.equal(actor(actors, 'echo').manager, 'office:helm')
  assert.equal(actor(actors, 'luna').manager, 'office:pixel')
  assert.equal(actor(actors, 'scout').action, 'coffee')
  assert.equal(actor(actors, 'pip').manager, 'office:lyra')
  assert.equal(actors.find(a => a.seat.agent.id === 'session:visitor')?.manager, undefined)
  const demo = activity.sync(layout(sampleAgents.map(a => ({ ...a, status: 'idle' }))))
  step(activity, 40)
  assert.ok(demo.every(a => !a.manager && a.action !== 'talking'))
})
