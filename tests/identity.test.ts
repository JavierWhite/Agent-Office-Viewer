import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sampleAgents } from '../src/data/agents.ts'
import { crew } from '../src/data/crew.ts'
import { character } from '../src/engine/characters.ts'
import { defaultGender, genderKey, genderOf, withGender } from '../src/engine/identity.ts'
import { painter } from '../src/engine/pixels.ts'
import type { Agent } from '../src/types/agent.ts'

test('the whole fictional cast keeps its design across the demo and the live office', () => {
  const female = new Set('Nova Pixel Luna Iris Echo Pip Fern Ruby Aegis Tide Lyra Vega'.split(' '))
  for (const agent of [...sampleAgents, ...crew]) {
    assert.equal(genderOf(agent), female.has(agent.name) ? 'female' : 'male', agent.name)
  }
})

test('session designs use normalized labels, independent of harness and session ID', () => {
  assert.equal(defaultGender('  LuNa  '), 'female')
  const labels = ['Arlo', 'External Session 33', 'René', '曜', 'Automaton 2']
  for (const name of labels) {
    const other = { ...sampleAgents[0], name: name.toUpperCase().normalize('NFD'), id: 'other' }
    assert.equal(genderOf({ ...other, harness: 'external' }), defaultGender(name))
  }
  assert.equal(new Set(labels.map(defaultGender)).size, 2)
})

test('saved edits follow an individual through renames without touching the source or demo', () => {
  const agent = sampleAgents[0]
  const key = genderKey(agent, true)
  const saved = JSON.parse(JSON.stringify({ [key]: 'female' }))
  assert.equal(genderOf(withGender(agent, true, saved)), 'female')
  assert.equal(genderOf(withGender({ ...agent, name: 'Forge' }, true, saved)), 'female')
  assert.equal(withGender({ ...agent, id: 'other' }, true, saved).gender, undefined)
  assert.equal(withGender(agent, false, saved), agent)
  assert.equal(withGender(agent, true, { [key]: 'invalid' }), agent)
  delete saved[key]
  assert.equal(genderOf(withGender(agent, true, saved)), 'male')
  assert.equal(agent.gender, undefined)
})

test('both pixel designs are available for every character', () => {
  function draw(agent: Agent) {
    const calls: number[][] = []
    const ctx = { fillRect: (...args: number[]) => calls.push(args) } as unknown as CanvasRenderingContext2D
    character(painter(ctx), 0, 0, agent)
    return calls
  }
  for (const agent of sampleAgents) {
    assert.notDeepEqual(draw({ ...agent, gender: 'male' }), draw({ ...agent, gender: 'female' }))
  }
})
