import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { IdleCleanup } from '../server/idleCleanup.ts'
import { configureCrew, crew, defaults } from '../src/data/crew.ts'
import type { Agent } from '../src/types/agent.ts'
import { maxIdleMinutes } from '../src/types/idleCleanup.ts'

const policy = { enabled: true, scope: 'custom', minutes: 1 }
const worker = defaults.find(a => a.rank === 'worker')!
const lead = defaults.find(a => a.id === worker.parentAgentId)!
const added: Agent = { ...worker, id: 'office:custom-one', name: 'New specialist' }
const team = [lead, worker, added]
function advance(t: TestContext, cleanup: IdleCleanup, seconds: number, agents: Agent[] = team) {
  const due: string[] = []
  for (let i = 0; i < seconds; i += 10) {
    t.mock.timers.tick(10_000)
    due.push(...cleanup.tick(agents, false))
  }
  return due
}

test('idle cleanup is opt-in and validates the threshold, scope and enabled flag', () => {
  const cleanup = new IdleCleanup()
  assert.deepEqual(cleanup.snapshot().policy, { enabled: false, scope: 'custom', minutes: 60 })
  assert.deepEqual(cleanup.tick(team, false), [])
  for (const value of [null, [], {}, { ...policy, enabled: 'yes' }, { ...policy, scope: 'everyone' },
    ...[0, -1, 1.2, NaN, Infinity, '1', maxIdleMinutes + 1].map(minutes => ({ ...policy, minutes }))])
    assert.throws(() => cleanup.configure(value), /idle/i)
  assert.equal(cleanup.snapshot().policy.enabled, false)
  cleanup.configure({ ...policy, minutes: maxIdleMinutes })
  cleanup.tick(team, false)
  assert.equal(cleanup.snapshot().candidates[0].remainingSeconds, 30 * 24 * 60 * 60)
  cleanup.configure({ ...policy, enabled: false })
  assert.deepEqual(cleanup.snapshot().candidates, [])
})

test('only the selected scope qualifies after a full continuous threshold', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const cleanup = new IdleCleanup()
  cleanup.configure(policy)
  const another = { ...worker, id: 'office:other' }
  const roster = [...team, another, { ...added, id: 'external:visitor' }, defaults[0]]
  cleanup.tick(roster, false)
  assert.deepEqual(advance(t, cleanup, 50, roster), [])
  assert.deepEqual(cleanup.snapshot().candidates, [{ id: added.id, name: added.name, remainingSeconds: 10 }])
  assert.deepEqual(advance(t, cleanup, 10, roster), [added.id])
  cleanup.touch(added.id)
  assert.deepEqual(cleanup.snapshot().candidates, [])
  assert.deepEqual(advance(t, cleanup, 10, roster), [])
  assert.equal(cleanup.snapshot().candidates[0].remainingSeconds, 60)
})

test('all-specialist cleanup protects a seat for each lead and prefers recently active workers', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const cleanup = new IdleCleanup()
  cleanup.configure({ ...policy, scope: 'all' })
  const solo = { ...added, id: 'office:custom-solo', parentAgentId: 'office:second-lead' }
  const roster = [...team, { ...lead, id: solo.parentAgentId }, solo, { ...added, id: 'visitor' }, defaults[0]]
  cleanup.tick(roster, false)
  assert.deepEqual(advance(t, cleanup, 20, roster), [])
  cleanup.touch(added.id)
  assert.deepEqual(advance(t, cleanup, 40, roster), [worker.id])
  const remaining = roster.filter(a => a.id !== worker.id)
  assert.deepEqual(advance(t, cleanup, 70, remaining), [])
  assert.deepEqual(cleanup.snapshot().candidates, [])
})

test('busy periods, non-idle status, missing records, gaps or duplicate IDs restart observations', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const cleanup = new IdleCleanup()
  cleanup.configure(policy)
  cleanup.tick(team, false)
  const interruptions: Partial<Agent>[] = [
    { status: 'working' }, { status: 'waiting' }, { status: 'error' }, { chatting: true },
    { visitLead: lead.id }, { runtimeTask: 'pending' }, { runtimeStatus: 'unknown' }, { runtimeStatus: 'stale' },
  ]
  for (const roster of [[lead, worker], [...team, added], ...interruptions.map(change => [lead, worker, { ...added, ...change }])]) {
    assert.deepEqual(advance(t, cleanup, 50), [])
    assert.deepEqual(advance(t, cleanup, 10, roster), [])
    assert.deepEqual(cleanup.snapshot().candidates, [])
    cleanup.tick(team, false)
  }
  assert.deepEqual(advance(t, cleanup, 50), [])
  t.mock.timers.tick(20_000)
  assert.deepEqual(cleanup.tick(team, false), [])
  assert.equal(cleanup.snapshot().candidates[0].remainingSeconds, 60)
  assert.deepEqual(advance(t, cleanup, 50), [])
  t.mock.timers.tick(10_000)
  assert.deepEqual(cleanup.tick(team, true), [])
  assert.equal(cleanup.snapshot().paused, true)
  assert.deepEqual(advance(t, cleanup, 10), [])
  assert.equal(cleanup.snapshot().candidates[0].remainingSeconds, 60)
})

test('settings survive a restart without counting offline time and unreadable settings disable cleanup', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const dir = mkdtempSync(join(tmpdir(), 'office-idle-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cleanup = new IdleCleanup(dir)
  cleanup.configure({ ...policy, extra: 'ignored' })
  cleanup.tick(team, false)
  assert.deepEqual(advance(t, cleanup, 50), [])
  const file = join(dir, 'idle-cleanup.json')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), policy)
  const restored = new IdleCleanup(dir)
  assert.deepEqual(restored.snapshot().policy, policy)
  assert.deepEqual(advance(t, restored, 10), [])
  assert.equal(restored.snapshot().candidates[0].remainingSeconds, 60)
  writeFileSync(file, 'invalid')
  const invalid = new IdleCleanup(dir)
  assert.equal(invalid.snapshot().policy.enabled, false)
  assert.match(invalid.snapshot().issue!, /off/)
  invalid.configure(policy)
  assert.equal(invalid.snapshot().issue, undefined)
})

test('dispatch reserves and restores an idle specialist without losing history or private chat', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  t.after(() => configureCrew({ additions: [], removed: [] }))
  let previous = false
  const desk = new Dispatch(undefined, async (_harness, prompt) => {
    previous = prompt.includes('Test the lighting')
    return JSON.stringify({ reply: 'Try the neutral view.' })
  })
  desk.changeRoster({ action: 'add', name: 'Ariel', role: 'Lighting artist', lead: lead.id, harness: 'Codex' })
  const id = desk.roster.additions[0].id
  await desk.chat(id, 'Test the lighting')
  desk.missions.push({ id: 'past', title: 'Study', status: 'done', started: 10,
    events: [{ by: id, text: 'Reviewed', kind: 'work', at: 30 }] })
  desk.configureCleanup(policy)
  function sweep(count: number) {
    for (let i = 0; i < count; i++) {
      t.mock.timers.tick(10000)
      desk.sweep()
    }
  }
  sweep(5)
  assert.deepEqual(desk.roster.removed, [])
  sweep(1)
  assert.deepEqual(desk.roster.removed, [id])
  assert.equal(crew.some(a => a.id === id), false)
  assert.equal(desk.missions[0].events[0].by, id)
  assert.deepEqual(desk.idleState().candidates, [])
  desk.changeRoster({ action: 'restore', id })
  sweep(1)
  assert.equal(desk.idleState().candidates[0].remainingSeconds, 60)
  await desk.chat(id, 'What should I try next?')
  assert.equal(previous, true)
  assert.deepEqual(desk.idleState().candidates, [])
})
