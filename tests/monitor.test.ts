import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sampleAgents } from '../src/data/agents.ts'
import { hitTarget, type Actor } from '../src/engine/activity.ts'
import { layout } from '../src/engine/layout.ts'

test('every monitor including Atlas and overflow desks opens its screen right up to the bezel', () => {
  const building = layout([...sampleAgents, { ...sampleAgents[2], id: 'overflow' }])
  for (const { agent, x, y } of building.seats) {
    for (const dx of [3, 14, 25]) {
      for (const dy of [33, 40, 48]) {
        const target = hitTarget(building, [], { x: x + dx, y: y + dy })
        assert.equal(target?.agent, agent)
        assert.equal(target.screen, true)
      }
    }
    for (const [dx, dy] of [
      [2, 40],
      [26, 40],
      [14, 32],
      [14, 49],
      [-7, 38],
      [0, 12],
    ]) {
      const target = hitTarget(building, [], { x: x + dx, y: y + dy })
      assert.equal(target?.agent, agent)
      assert.equal(target.screen, false)
    }
  }
  assert.equal(hitTarget(building, [], { x: 0, y: 0 }), undefined)
})

test('the monitor takes priority over a passerby while nearby character clicks still open profiles', () => {
  const building = layout(sampleAgents)
  const [chief, visitor] = building.seats
  const actor: Actor = { seat: visitor, action: 'walking', facing: 1, x: chief.x + 14, y: chief.y + 60 }
  assert.deepEqual(hitTarget(building, [actor], { x: actor.x, y: actor.y - 20 }), {
    agent: chief.agent,
    screen: true,
  })
  assert.deepEqual(hitTarget(building, [actor], { x: actor.x, y: actor.y - 8 }), {
    agent: visitor.agent,
    screen: false,
  })
})
