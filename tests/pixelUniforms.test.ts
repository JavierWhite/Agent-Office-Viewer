import { test } from 'node:test'
import assert from 'node:assert/strict'
import uniforms from '../src/data/uniforms.json' with { type: 'json' }
import { sampleAgents } from '../src/data/agents.ts'
import { arms, character } from '../src/engine/characters.ts'
import { cosplayDesign, genderOf } from '../src/engine/identity.ts'
import { painter } from '../src/engine/pixels.ts'
import type { Agent, Outfit } from '../src/types/agent.ts'

// Compose the actual sprite rectangles, including overlapping sleeves and hair.
function pixels(agent: Agent, outfit: Outfit, nod: number, hand: number) {
  const rows = Array.from({ length: 32 }, () => Array<string>(32).fill(''))
  const ctx = {
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      assert.ok([x, y, w, h].every(Number.isInteger))
      for (let j = y; j < y + h; j++) rows[j].fill(this.fillStyle, x, x + w)
    },
  }
  const brush = painter(ctx as unknown as CanvasRenderingContext2D)
  const subject = { ...agent, outfit }
  character(brush, 16, 4, subject, nod)
  arms(brush, 16, 25, subject, hand)
  return rows
}

function compare(agent: Agent) {
  for (const [nod, frame] of [[0, -1], [1, 0], [3, 1]]) {
    const suit = pixels(agent, 'suit', nod, frame)
    const team = pixels(agent, 'team', nod, frame)
    const expected = suit.map(row => row.slice())
    if (agent.id === 'atlas') assert.ok(!team.flat().includes('#542b78'))
    assert.deepEqual(team.slice(0, 22), expected.slice(0, 22), agent.name + ' face and hair')
    assert.deepEqual(team.flat().map(Boolean), expected.flat().map(Boolean), agent.name + ' silhouette')
    for (const side of [0, 1]) {
      const top = 26 - (frame === side ? 2 : 0)
      const left = 13 + side * 11
      for (let y = top; y < top + 4; y++) {
        assert.deepEqual(team[y].slice(left, left + 5), suit[y].slice(left, left + 5), agent.name + ' hand')
      }
    }
    assert.notDeepEqual(team.slice(22), suit.slice(22))
    assert.deepEqual(pixels(agent, 'suit', nod, frame), suit)
  }
  const colors = pixels(agent, 'team', 0, -1).slice(22).flat()
  const { cloth, facing, accent } = uniforms[agent.department]
  for (const color of [cloth, facing, accent]) assert.ok(colors.includes(color), agent.name + ' ' + color)
}

test('Atlas and Nova retain their pixel silhouette and hand motion with team jackets', () => {
  compare(sampleAgents.find((a) => a.id === 'atlas')!)
  compare(sampleAgents.find((a) => a.id === 'nova')!)
})

test('all six pixel uniforms use the shared colors and preserve the wearer while moving', () => {
  for (const agent of sampleAgents) compare(agent)
})

test('cosplay recolors only garments and a beard touches only the lower face', () => {
  for (const agent of sampleAgents) {
    const suit = pixels(agent, 'suit', 0, -1)
    if (genderOf(agent) === 'female') {
      const { cloth, facing, accent } = cosplayDesign(agent)!
      const costume = pixels(agent, 'cosplay', 0, -1)
      assert.deepEqual(costume.slice(0, 22), suit.slice(0, 22), agent.name)
      for (const tone of [cloth, facing, accent]) assert.ok(costume.flat().includes(tone), agent.name)
    } else {
      const beard = pixels({ ...agent, beard: true }, 'suit', 0, -1)
      assert.deepEqual(beard.slice(0, 18), suit.slice(0, 18))
      assert.notDeepEqual(beard.slice(18, 21), suit.slice(18, 21))
      assert.deepEqual(beard.slice(21), suit.slice(21))
      assert.deepEqual(beard.flat().map(Boolean), suit.flat().map(Boolean))
    }
  }
})
