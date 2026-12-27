import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FrameStats } from '../src/engine/frameStats.ts'
import { runtimePulse, runtimeSnapshot } from '../src/engine/workflow.ts'
import { debrief } from '../src/engine/debrief.ts'
import { defaults } from '../src/data/crew.ts'
import type { Mission } from '../src/types/atlas.ts'

test('office timings separate navigation and first visible agent, clear paused, old and hidden intervals', () => {
  const stats = new FrameStats()
  stats.begin('Pixel', 120)
  stats.draw(130, false, false, false)
  for (let i = 0; i <= 400; i++) stats.draw(140 + i * 20, true, false, false)
  assert.deepEqual(stats.read(8140), {
    mode: 'Pixel', paused: false, switchMs: undefined, firstMs: 10, agentMs: 20, navigationMs: 140, fps: 50, p95: 20, frames: 250,
  })
  assert.equal(stats.read(10000).fps, undefined)
  stats.draw(10001, true, false, true)
  assert.equal(stats.read(10002).frames, 0)
  stats.draw(10020, true, true, false)
  assert.equal(stats.read(10021).paused, true)
  stats.begin('Anime', 10022)
  assert.equal(stats.read(10023).agentMs, undefined)
  assert.equal(stats.read(10023).paused, false)
})

test('pending and running are distinct, seats and stale polls never imply active models', () => {
  const native = { ...defaults[0], model: 'reported', id: 'native', runtimeStatus: 'running' as const }
  const poll = runtimeSnapshot(undefined, [native, native, { ...native, id: 'pending', runtimeStatus:'starting' }], 100, true)
  const office = runtimeSnapshot(undefined, [defaults[0], { ...defaults[1], runtimeStatus:'completed' }], 110, true)
  const stats = runtimePulse(poll, office, 120)
  assert.deepEqual(stats.running.map(r => r.model), ['reported'])
  assert.deepEqual(stats.pending.map(r => r.id), ['pending'])
  assert.equal(office.rows[1].model, undefined)
  assert.equal(runtimePulse(poll, office, 6200).running.length, 0)
  assert.equal(runtimePulse(undefined, undefined, 130).ready, false)
})

test('one debrief per lead, assignments differ from reported work, private instructions stay out', () => {
  const task: Mission = { id: 'sample', status: 'review', title: 'Fixture', started: 10, events: [
    { kind: 'assign', by: 'office:atlas', to: 'office:forge', at: 10, text: 'Private plan' },
    { kind: 'assign', by: 'office:forge', to: 'office:nova', at: 11, text: 'Private brief' },
    { kind: 'chat', by: 'office:nova', at: 12, text: 'Private conversation' },
    { kind: 'work', by: 'office:nova', at: 13, text: 'Done' },
    { kind: 'work', by: 'office:nova', at: 14, text: 'Updated' },
    { kind: 'result', by: 'office:atlas', at: 15, text: 'Review needed' },
  ] }
  const agenda = debrief(defaults, task)
  assert.equal(agenda.length, 1 + defaults.filter(a => a.rank === 'lead').length)
  assert.equal(agenda[0].summary, 'Approval needed')
  assert.equal(agenda[0].assignments, 2)
  const dev = agenda.find(row => row.agent.name === 'Forge')!
  assert.equal(dev.reports, 1)
  assert.equal(dev.excerpt?.author, 'Nova')
  assert.equal(dev.excerpt?.text, 'Updated')
  assert.equal(agenda.filter(row => row.engaged).length, 2)
  assert.doesNotMatch(JSON.stringify(agenda), /Private /)
  assert.equal(debrief(defaults)[0].reports, 0)
  assert.deepEqual(debrief([]), [])
})


test('switch time includes module loading, resets on navigation, and ignores cancelled toggles', () => {
  const stats = new FrameStats()
  stats.select('Anime', 10)
  stats.begin('Anime', 120)
  stats.draw(151, true, false, false)
  assert.equal(stats.read(152).switchMs, 141)
  assert.equal(stats.read(152).firstMs, 31)
  stats.select('Pixel', 160)
  stats.cancelSelection()
  stats.begin('Pixel', 200)
  stats.draw(203, true, false, false)
  assert.equal(stats.read(204).switchMs, undefined)
})
