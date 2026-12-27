import assert from 'node:assert/strict'
import { test } from 'node:test'
import { atlasAgents, characterHistory, characterSummary, runtimeSnapshot } from '../src/engine/workflow.ts'
import type { Agent, RuntimeStatus } from '../src/types/agent.ts'
import type { Mission, Update } from '../src/types/atlas.ts'

type Character = Parameters<typeof characterSummary>[0][number]
type View = ReturnType<typeof runtimeSnapshot>
const now = 1_800_000_000_000
function character(id: string, status: Character['status'], kind: Character['kind'] = 'character'): Character {
  return {
    id, name: 'Portrait ' + id, status, kind, owner: 'Art', updatedAt: now,
    portrait: id + '.png', blend: id + '.blend', glb: id + '.glb',
  }
}

test('creating, revising and removing registered characters updates the rows, totals and change history', () => {
  const initial = [character('alpha', 'in progress'), character('beta', 'blocked')]
  const created = [...initial, character('gamma', 'awaiting review')]
  const revised = [created[0], created[1], { ...character('gamma', 'approved'), updatedAt: now + 1 }]
  const removed = revised.slice(1)
  const statuses = ['in progress', 'awaiting review', 'approved', 'blocked', 'archived'] as const
  for (const records of [[], initial, created, revised, removed, []]) {
    const { rows, totals } = characterSummary(records)
    assert.deepEqual(rows.map(c => c.id).sort(), records.map(c => c.id).sort())
    assert.equal(totals.registered, records.length)
    for (const status of statuses)
      assert.equal(totals[status], records.filter(c => c.status === status).length, status)
  }
  for (const [before, after, id, status, previous] of [
    [initial, created, 'gamma', 'awaiting review', undefined],
    [created, revised, 'gamma', 'approved', 'awaiting review'],
    [revised, removed, 'alpha', 'removed', 'in progress'],
  ] as const) {
    const events = characterHistory(before, after, now + 2)
    assert.equal(events.length, 1)
    assert.deepEqual([events[0].id, events[0].previous, events[0].status], [id, previous, status])
  }
  assert.deepEqual(characterHistory(revised, revised, now + 3), [])
})

test('archive is separate from active registration, with placeholders, examples and duplicates excluded', () => {
  const active = character('bravo', 'awaiting review')
  const archived = character('echo', 'archived')
  const noise = [character('sample', 'approved', 'example'), character('blank', 'blocked', 'placeholder')]
  const { rows, totals } = characterSummary([active, archived, ...noise, { ...active }])
  assert.deepEqual(rows.map(c => c.id).sort(), [active.id, archived.id])
  assert.equal(totals.registered, 1)
  assert.equal(totals.archived, 1)
  assert.equal(totals['awaiting review'], 1)
  assert.equal(totals.approved, 0)
  assert.equal(totals.blocked, 0)
})

function agent(id: string, runtimeStatus?: RuntimeStatus, parentAgentId?: string, updatedAt = now): Agent {
  return {
    id, name: 'Worker ' + id, status: 'working', department: 'Dev', harness: 'Fixture',
    model: 'Unknown', modelType: 'unknown', skills: [], parentAgentId, updatedAt,
    runtimeTask: 'Verification', runtimeStatus,
  }
}
function checkTotals(view: View, expected: Record<string, RuntimeStatus>) {
  assert.deepEqual(view.rows.map(r => r.id).sort(), Object.keys(expected).sort())
  for (const row of view.rows) assert.equal(row.status, expected[row.id], row.id)
  for (const status of ['queued', 'starting', 'running', 'waiting', 'completed', 'failed', 'cancelled', 'stale', 'unknown'] as const)
    assert.equal(view.totals[status], Object.values(expected).filter(value => value === status).length, status)
}
function checkBranch(view: View, id: string, direct: number, active: number, descendants: number) {
  const row = view.rows.find(item => item.id === id)
  assert.ok(row, id)
  assert.deepEqual([row.direct, row.activeDirect, row.descendants], [direct, active, descendants], id)
}

test('parent and child start and finish independently, preserving each observed change once', () => {
  const initial = runtimeSnapshot(undefined, [], now, true)
  checkTotals(initial, {})
  const parent = agent('parent', 'running')
  const withParent = runtimeSnapshot(initial, [parent], now + 1, true)
  checkTotals(withParent, { parent: 'running' })
  const child = agent('child', 'starting', parent.id, now + 2)
  const starting = runtimeSnapshot(withParent, [parent, child], now + 2, true)
  checkTotals(starting, { parent: 'running', child: 'starting' })
  checkBranch(starting, 'parent', 1, 1, 1)
  const running = runtimeSnapshot(starting, [parent, agent('child', 'running', parent.id, now + 3)], now + 3, true)
  checkTotals(running, { parent: 'running', child: 'running' })
  const done = agent('child', 'completed', parent.id, now + 4)
  const finished = runtimeSnapshot(running, [parent, done], now + 4, true)
  checkTotals(finished, { parent: 'running', child: 'completed' })
  checkBranch(finished, 'parent', 1, 0, 1)
  const records = [agent('parent', 'completed', undefined, now + 5), done]
  const complete = runtimeSnapshot(finished, records, now + 5, true)
  checkTotals(complete, { parent: 'completed', child: 'completed' })
  assert.equal(complete.history.filter(e => e.id === 'child' && e.previous === 'running' && e.status === 'completed').length, 1)
  assert.equal(complete.history.filter(e => e.id === 'parent' && e.status === 'completed').length, 1)
  assert.deepEqual(runtimeSnapshot(complete, records, now + 6, true).history, complete.history)
})

test('nested descendants and direct active workers agree with the unique source IDs in any input order', () => {
  const source = [
    agent('lead', 'running'), agent('a', 'waiting', 'lead'), agent('b', 'queued', 'lead'),
    agent('c', 'running', 'a'), agent('d', 'cancelled', 'c'), agent('e', 'failed', 'a'),
    agent('c', 'running', 'a'), agent('f', 'starting', 'lead'),
  ]
  for (const records of [source, [...source].reverse()]) {
    const view = runtimeSnapshot(undefined, records, now, true)
    checkTotals(view, { lead: 'running', a: 'waiting', b: 'queued', c: 'running', d: 'cancelled', e: 'failed', f: 'starting' })
    checkBranch(view, 'lead', 3, 2, 6)
    checkBranch(view, 'a', 2, 1, 3)
    checkBranch(view, 'c', 1, 0, 1)
    checkBranch(view, 'd', 0, 0, 0)
    assert.equal(view.history.filter(e => e.id === 'c').length, 1)
  }
})

test('a missing parent is never invented and an unconfirmed status never becomes running', () => {
  const child = agent('orphan', undefined, 'absent')
  const view = runtimeSnapshot(undefined, [child, agent('new', 'queued', 'orphan')], now, true)
  checkTotals(view, { orphan: 'unknown', new: 'queued' })
  checkBranch(view, 'orphan', 1, 0, 1)
  const empty = runtimeSnapshot(undefined, [], now, false)
  checkTotals(empty, {})
  assert.equal(empty.connected, false)
})

test('reconnect reconciles missed events, preserves actual completions and never guesses a missing result', () => {
  const initial = runtimeSnapshot(undefined, [
    agent('lead', 'running'), agent('one', 'running', 'lead'), agent('two', 'completed', 'lead'),
  ], now, true)
  const disconnected = runtimeSnapshot(initial, [], now + 100, false)
  assert.equal(disconnected.connected, false)
  checkTotals(disconnected, { lead: 'stale', one: 'stale', two: 'completed' })
  const records = [agent('lead', 'running', undefined, now + 300), agent('three', 'waiting', 'lead', now + 300)]
  const resumed = runtimeSnapshot(disconnected, records, now + 300, true)
  assert.equal(resumed.connected, true)
  checkTotals(resumed, { lead: 'running', one: 'stale', two: 'completed', three: 'waiting' })
  checkBranch(resumed, 'lead', 3, 1, 3)
  assert.equal(resumed.history.some(e => e.id === 'one' && e.status === 'completed'), false)
  const reconciled = runtimeSnapshot(resumed, [...records, agent('one', 'failed', 'lead', now + 400)], now + 400, true)
  checkTotals(reconciled, { lead: 'running', one: 'failed', two: 'completed', three: 'waiting' })
  assert.equal(reconciled.history.filter(e => e.id === 'one' && e.previous === 'stale' && e.status === 'failed').length, 1)
})

test('late snapshots and duplicate observations cannot resurrect a terminal worker', () => {
  const original = { ...agent('worker', 'running'), name: 'Codex DD8' }
  const completion = { ...original, updatedAt: now + 1, runtimeStatus: 'completed' as const }
  for (const records of [[original, completion], [completion, original]]) {
    const view = runtimeSnapshot(undefined, records, now + 1, true)
    checkTotals(view, { worker: 'completed' })
    assert.doesNotMatch(JSON.stringify(view), /Codex DD8/)
    checkTotals(runtimeSnapshot(view, [original], now, true), { worker: 'completed' })
    checkTotals(runtimeSnapshot(view, [original], now + 2, true), { worker: 'completed' })
  }
})

test('an Atlas routing plan or available roster does not confirm workers without execution evidence', () => {
  const agents = ['lead', 'artist', 'detail', 'unused'].map(id => agent(id))
  const mission: Mission = {
    id: 'synthetic', title: 'private-fixture', status: 'running', started: now, events: [],
    ownerIds: agents.map(a => a.id), parallel: ['artist', 'detail', 'unused'], active: 'lead',
  }
  const read = () => runtimeSnapshot(undefined, atlasAgents({ ready: true, agents, missions: [mission] }), now + 100, true)
  function emit(by: string, kind: Update['kind'], to?: string) {
    mission.events.push({ at: now + mission.events.length, by, kind, to, text: 'private-fixture' })
  }
  checkTotals(read(), {})
  emit('lead', 'start')
  emit('lead', 'assign', 'artist')
  checkTotals(read(), { lead: 'running' })
  emit('artist', 'start')
  emit('artist', 'assign', 'detail')
  emit('detail', 'start')
  mission.active = 'detail'
  const live = read()
  assert.deepEqual(live.rows.map(row => row.id).sort(), ['artist', 'detail', 'lead'])
  checkBranch(live, 'lead', 1, 1, 2)
  checkBranch(live, 'artist', 1, 1, 1)
  assert.doesNotMatch(JSON.stringify(live), /private-fixture/)
  emit('detail', 'work')
  emit('artist', 'work')
  emit('lead', 'result')
  mission.status = 'done'
  mission.active = undefined
  mission.parallel = []
  const finished = read()
  checkTotals(finished, { lead: 'completed', artist: 'completed', detail: 'completed' })
  checkBranch(finished, 'lead', 1, 0, 2)
})

test('an explicit Atlas stop is cancellation and a later direct chat is new work', () => {
  const worker = agent('worker')
  const mission: Mission = {
    id: 'synthetic', title: 'private-fixture', status: 'cancelled', started: now, ended: now + 2,
    events: [
      { by: worker.id, kind: 'start', at: now, text: '' },
      { by: worker.id, kind: 'stop', at: now + 1, text: 'private-fixture' },
    ],
  }
  const office = { ready: true, agents: [worker], missions: [mission] }
  const stopped = runtimeSnapshot(undefined, atlasAgents(office, now + 3), now + 3, true)
  checkTotals(stopped, { worker: 'cancelled' })
  const chat = atlasAgents({ ...office, chatAgent: worker.id }, now + 4)
  const resumed = runtimeSnapshot(stopped, chat, now + 4, true)
  checkTotals(resumed, { worker: 'running' })
  assert.equal(resumed.history[0].previous, 'cancelled')
  assert.notEqual(resumed.rows[0].task, stopped.rows[0].task)
  assert.doesNotMatch(JSON.stringify(resumed), /private-fixture/)
})

test('Atlas test events depend on the final project result and exclude test output', () => {
  const worker = agent('worker')
  for (const [status, expected] of [['passed', 'completed'], ['failed', 'failed'], ['error', 'failed']] as const) {
    const mission: Mission = {
      id: 'synthetic', title: 'private-fixture', status: 'done', started: now, ended: now + 5,
      project: { name: 'fixture', count: 1, test: 'unit', result: { status, message: 'private-fixture' } },
      events: [
        { by: worker.id, kind: 'start', at: now, text: '' },
        { by: worker.id, kind: 'test', at: now + 1, text: 'private-fixture' },
      ],
    }
    const parsed = atlasAgents({ ready: true, agents: [worker], missions: [mission] })
    const view = runtimeSnapshot(undefined, parsed, now + 6, true)
    checkTotals(view, { worker: expected })
    assert.doesNotMatch(JSON.stringify(view), /private-fixture/)
  }
})

test('missing IDs expire after fresh samples only, while status history survives', () => {
  const root = agent('lead', 'running')
  const source = [root, agent('child', 'running', 'lead'), agent('done', 'completed', 'lead')]
  const initial = runtimeSnapshot(undefined, source, now, true)
  const missed = runtimeSnapshot(initial, [root], now + 1, true)
  checkTotals(missed, { lead: 'running', child: 'stale', done: 'completed' })
  const disconnected = runtimeSnapshot(missed, [], now + 20000, false)
  checkTotals(disconnected, { lead: 'stale', child: 'stale', done: 'completed' })
  const resumed = runtimeSnapshot(disconnected, [root], now + 21000, true)
  const view = runtimeSnapshot(resumed, [root], now + 27000, true)
  checkTotals(view, { lead: 'running' })
  checkBranch(view, 'lead', 0, 0, 0)
  assert.deepEqual(view.history.filter(h => h.id === 'child').map(h => h.status), ['stale','running'])
})

test('ending a chat restores the real previous task without keeping a stale chat', () => {
  const worker = agent('office:artist', 'completed')
  const prior = runtimeSnapshot(undefined, [worker], now, true)
  const chat = runtimeSnapshot(prior, [{ ...worker, runtimeStatus: 'running', updatedAt: now + 1,
    runtimeTask: 'Direct chat' }], now + 1, true)
  checkTotals(chat, { 'office:artist': 'running' })
  const restored = runtimeSnapshot(chat, [worker], now + 2, true)
  checkTotals(restored, { 'office:artist': 'completed' })
  assert.equal(restored.rows[0].task, prior.rows[0].task)
})

test('a removed Atlas participant leaves on the next authoritative snapshot even with no further events', () => {
  const chat = runtimeSnapshot(undefined, [agent('office:artist', 'running')], now, true)
  const resumed = runtimeSnapshot(chat, [], now + 1, true)
  checkTotals(resumed, {})
  assert.equal(resumed.history[0].status, 'removed')
  assert.ok(!resumed.history.some(event => event.status === 'completed'))
})
