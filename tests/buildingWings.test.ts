import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sampleAgents } from '../src/data/agents.ts'
import { floorColumns, aisle, layout, LEFT, RIGHT, ROOM, W, order } from '../src/engine/layout.ts'
import { fit, home, move, world } from '../src/engine/camera.ts'
import { hitTarget } from '../src/engine/activity.ts'
import { catPosition } from '../src/engine/cats.ts'
import { outdoors, skyMotion } from '../src/engine/outdoors.ts'
import { painter } from '../src/engine/pixels.ts'
import { daylight } from '../src/engine/daylight.ts'

const extra = (count: number) => Array.from({ length: count }, (_, n) => ({
  ...sampleAgents[2], id: 'test-' + n, department: order[n % order.length], rank: 'worker' as const,
}))

test('left and right columns absorb occupied seats before adding floors and keep the central plan', () => {
  const base = layout(sampleAgents)
  const roster = [...sampleAgents, ...extra(order.length * 4)]
  const slim = layout(roster)
  const wide = layout(roster, { left: 1, right: 1 })
  assert.equal(slim.basement - wide.basement, 3)
  assert.equal(wide.basement, base.basement)
  assert.deepEqual(wide.rooms.slice(0, order.length), base.rooms)
  assert.deepEqual(floorColumns(wide, 0), [LEFT, RIGHT])
  assert.deepEqual(floorColumns(wide, wide.basement), [LEFT, RIGHT])
  assert.deepEqual(floorColumns(wide, 1), [LEFT - ROOM, LEFT, RIGHT, RIGHT + ROOM])
  assert.deepEqual(layout(roster, { left: -1, right: 999 }), slim)
  assert.deepEqual(layout(roster, { left: 0.5, right: Infinity }), slim)
  assert.equal(layout([], { left: 1, Dev: 8 }).rooms.length, 9)
  assert.equal(layout([], { left: 1, Dev: 12 }).basement, 5)
})

test('all nine width combinations keep every monitor clickable at fit and after zoom and pan', () => {
  const roster = [...sampleAgents, ...extra(69)]
  for (const left of [0, 1, 2]) for (const right of [0, 1, 2]) {
    const b = layout(roster, { left, right, QA: 24 })
    assert.equal(b.width, W + (left + right) * ROOM)
    assert.equal(b.seats.length, roster.length)
    assert.equal(new Set(b.seats.map(s => s.agent.id)).size, roster.length)
    assert.equal(new Set(b.rooms.map(r => r.floor + '/' + r.x)).size, b.rooms.length)
    const frame = fit({ width: 390, height: 260 }, b.height, b.width)
    assert.ok(frame.width <= 390.01 && frame.height <= 260.01)
    for (const s of b.seats) {
      assert.ok(s.floor < b.basement && s.x > b.left && s.x < b.left + b.width)
      const p = { x: (s.x + 14 - b.left) / b.width - .5, y: (s.y + 40) / b.height - .5 }
      for (const cam of [home, move(home, 4, p, { x: .05, y: -.1 }, b.height, b.width)]) {
        const screen = { x: cam.x + p.x * cam.zoom, y: cam.y + p.y * cam.zoom }
        const hit = hitTarget(b, [], world(cam, screen, b.height, b.width, b.left))
        assert.equal(hit?.agent.id, s.agent.id)
        assert.ok(hit.screen)
      }
    }
  }
})

test('both cats reach the new outer aisles without entering the basement', () => {
  const b = layout(sampleAgents, { left: 2, right: 1 })
  for (const cat of ['Miso', 'Pepper'] as const) {
    const visited = new Set<string>()
    for (let ms = 0; ms < 400000; ms += 100) {
      const p = catPosition(b, cat, ms)
      assert.ok(p.y < aisle(b.basement))
      if (p.x < LEFT - ROOM) visited.add('left')
      if (p.x > RIGHT + ROOM) visited.add('right')
    }
    assert.equal(visited.size, 2)
  }
})

test('night sky details extend to each wing while the roof and original stars stay anchored', () => {
  function sky(left: number, right: number) {
    const b = layout(sampleAgents, { left, right })
    const stars: number[] = [], clouds: number[] = []
    const ctx = { save() {}, restore() {}, translate() {}, fillRect() {} } as unknown as CanvasRenderingContext2D
    const paint = painter(ctx)
    paint.rect = (x, y, w, h, color) => {
      if (color === '#ffe8d6') stars.push(x)
      if (w === 44 && h === 1 && y < 23) clouds.push(x)
    }
    outdoors(paint, b.height, daylight(0), b.left, b.width)
    let airship = 0
    paint.stamp = x => { airship = x }
    for (const x of [b.left, 0, b.left + b.width - 20]) {
      skyMotion(paint, (x - b.left + 36) * 95, b.left, b.width)
      assert.equal(airship, x)
    }
    return { stars, clouds }
  }
  const central = sky(0, 0)
  const wide = sky(2, 2)
  for (const kind of ['stars', 'clouds'] as const) {
    assert.deepEqual(wide[kind].filter(x => x >= 0 && x < W), central[kind])
    for (const start of [-2 * ROOM, -ROOM, W, W + ROOM]) {
      assert.ok(wide[kind].some(x => x >= start && x < start + ROOM))
    }
  }
})
