import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sampleAgents } from '../src/data/agents.ts'
import { catPosition } from '../src/engine/cats.ts'
import { aisle, FLOOR, LEFT, LIFT, RIGHT, ROOM, layout } from '../src/engine/layout.ts'

for (const name of ['Miso', 'Pepper'] as const) {
  test(name + ' visits every office and returns without entering the server room', () => {
    const extras = Array.from({ length: 10 }, (_, i) => ({ ...sampleAgents[2], id: 'visitor-' + i }))
    for (const building of [layout(sampleAgents), layout([...sampleAgents, ...extras])]) {
      const rooms = [
        { x: LEFT, floor: 0 }, { x: RIGHT, floor: 0 }, ...building.rooms,
      ]
      const visited = new Set<string>()
      let previous = catPosition(building, name, 0)
      let returned = false
      for (let elapsed = 100; elapsed <= 170000; elapsed += 100) {
        const position = catPosition(building, name, elapsed)
        const { x, y, action } = position
        assert.ok(y <= aisle(building.basement - 1))
        assert.ok(Number.isInteger(x) && Number.isInteger(y))
        assert.ok(Math.hypot(x - previous.x, y - previous.y) <= 10)
        if (action === 'ride') {
          assert.equal(x, LIFT)
          if (previous.y > y) returned = true
        } else {
          assert.equal((y - aisle(0)) % FLOOR, 0)
          if (action === 'rest') {
            const room = rooms.find((r) => x > r.x && x < r.x + ROOM && y === aisle(r.floor))
            if (room) visited.add(room.floor + '-' + room.x)
          }
        }
        previous = position
      }
      assert.ok(returned)
      assert.equal(visited.size, rooms.length)
    }
  })
}

test('the cats stay apart and a paused redraw preserves their poses', () => {
  const building = layout(sampleAgents)
  for (let elapsed = 0; elapsed < 100000; elapsed += 250) {
    const a = catPosition(building, 'Miso', elapsed)
    const b = catPosition(building, 'Pepper', elapsed)
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 32)
    assert.deepEqual(a, catPosition(building, 'Miso', elapsed))
  }
})

test('return trips stay clear of the other cat on tall floors and never reach equipment', () => {
  for (const basement of [4, 5, 16, 17, 34, 39, 100]) {
    const building = { ...layout([]), basement }
    for (let elapsed = 0; elapsed < basement * 23000; elapsed += 45) {
      const a = catPosition(building, 'Miso', elapsed)
      const b = catPosition(building, 'Pepper', elapsed)
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 32)
      assert.ok(Math.max(a.y, b.y) <= aisle(basement - 1))
    }
  }
})
