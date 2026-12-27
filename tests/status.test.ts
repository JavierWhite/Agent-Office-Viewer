import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { configureCrew, defaults, staffing } from '../src/data/crew.ts'
import { agentStatus } from '../src/engine/agentStatus.ts'
import type { Agent } from '../src/types/agent.ts'
import type { Mission, Update } from '../src/types/atlas.ts'

function report(task: Mission) {
  return agentStatus({ missions: [task], ready: true, agents: staffing(task) })!
}
function names(agents: Agent[]) {
  return agents.map((a) => a.name)
}
function event(kind: Update['kind'], by: string, to?: string): Update {
  return { kind, by: 'office:' + by, to: to && 'office:' + to, at: 1, text: 'Synthetic fixture' }
}

test('the roster distinguishes a missing snapshot from zero agents and tracks live roster changes', (t) => {
  const office = new Dispatch()
  t.after(() => configureCrew({ additions: [], removed: [] }))
  const snapshot = { ready: false, missions: [] }
  assert.equal(agentStatus(snapshot), undefined)
  assert.equal(agentStatus({ ...snapshot, agents: [] })?.groups.all.length, 0)
  const read = () => agentStatus({ ...snapshot, agents: staffing() })!.groups
  office.changeRoster({ action: 'add', name: 'Pluto', role: 'Tester', harness: 'Codex', lead: 'office:fern' })
  assert.equal(read().all.length, defaults.length + 1)
  assert.equal(read().idle.length, defaults.length + 1)
  assert.ok(names(read().all).includes('Pluto'))
  office.changeRoster({ action: 'remove', id: 'office:nova' })
  assert.equal(read().all.length, defaults.length)
  assert.ok(!names(read().all).includes('Nova'))
  office.changeRoster({ action: 'restore', id: 'office:nova' })
  assert.equal(read().all.length, defaults.length + 1)
})

test('advising an assigned peer leaves the helper waiting for their own assignment', async (t) => {
  const plan = (...names: string[]) =>
    JSON.stringify({ assignments: names.map((name) => ({ name, brief: 'Job' })) })
  const replies = [plan('Forge'), plan('Nova', 'Byte'), 'Q1', 'A1', 'Report 1', 'Q2', 'A2', 'Report 2', 'Summary']
  const office = new Dispatch(undefined, async () => replies.shift()!)
  t.after(() => configureCrew({ additions: [], removed: [] }))
  // Dispatch prefers an unassigned helper when one is available.
  office.changeRoster({ action: 'remove', id: 'office:flux' })
  const frames: ReturnType<typeof report>[] = []
  office.subscribe(() => frames.push(report(office.missions[0])))
  const task = await office.start('Synthetic task', ['office:forge'])
  assert.equal(task.status, 'done')
  const meeting = frames.find(({ groups }) => groups.meeting.length)!
  assert.deepEqual(names(meeting.groups.meeting), ['Nova', 'Byte'])
  assert.equal(meeting.groups.idle.length, meeting.groups.all.length - 2)
  assert.ok(frames.some(({ groups }) =>
    names(groups.working).includes('Nova') && names(groups.waiting).includes('Byte')))
  assert.equal(report(task).groups.idle.length, meeting.groups.all.length)
})

test('a swarm counts simultaneous agents once and attributes unresolved issues after synthesis', () => {
  const task: Mission = {
    id: 'm', title: 'Swarm', started: 1, status: 'running', swarm: 'active',
    active: 'office:byte', parallel: ['office:nova', 'office:byte'],
    events: [event('start', 'nova'), event('start', 'byte')],
  }
  assert.deepEqual(names(report(task).groups.working), ['Nova', 'Byte'])
  task.events.push(event('work', 'nova'))
  assert.deepEqual(names(report(task).groups.working), ['Byte'])
  task.events.push(event('issue', 'byte'), event('issue', 'luna'), event('result', 'atlas'))
  task.status = 'blocked'
  const { groups } = report(task)
  assert.deepEqual(names(groups.error), ['Byte', 'Luna'])
  assert.equal(groups.working.length, 0)
  assert.equal(groups.idle.length, groups.all.length - 2)
})

test('direct chat and staffing decisions supersede activity from the last task', () => {
  const task: Mission = {
    id: 'm', title: 'Interrupted', started: 1, status: 'cancelled',
    active: 'office:forge', meeting: ['office:forge', 'office:nova'],
    events: [event('assign', 'forge', 'byte'), event('stop', 'forge')],
  }
  assert.equal(report(task).groups.idle.length, defaults.length)
  task.status = 'failed'
  task.events.push(event('issue', 'forge'))
  assert.deepEqual(names(report(task).groups.error), ['Forge'])
  const active = 'office:byte'
  const snapshot = { missions: [task], ready: true, agents: staffing(task, active) }
  const proposal = { id: 'vote', by: active, priority: 'Test coverage', started: 2, ballots: [] }
  const vote = agentStatus({ ...snapshot, vote: { ...proposal, status: 'running', active } })!
  assert.equal(vote.phase, 'Staffing vote in progress')
  assert.deepEqual(names(vote.groups.working), ['Byte'])
  assert.equal(vote.groups.working[0].tool, undefined)
  assert.equal(vote.groups.error.length, 0)
  const pending = { ...proposal, status: 'pending' as const }
  assert.equal(agentStatus({ ...snapshot, vote: pending })?.phase, 'Staffing decision needed')
  const chat = agentStatus({ ...snapshot, vote: pending, chatAgent: active })!
  assert.equal(chat.phase, 'Direct chat')
  assert.deepEqual(names(chat.groups.working), ['Byte'])
  assert.equal(chat.groups.working[0].tool, undefined)
  assert.equal(chat.groups.working[0].modelType, 'local')
})
