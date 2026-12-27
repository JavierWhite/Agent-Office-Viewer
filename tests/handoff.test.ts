import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Dispatch, readPlan } from '../server/dispatch.ts'
import { LocalTaskError } from '../server/runner.ts'
import { configureCrew, crew, nextSpecialist, leads, staffing } from '../src/data/crew.ts'
import { agentStatus } from '../src/engine/agentStatus.ts'
import { observedAgent, transcript } from '../server/session.ts'

const pixel = leads.find(a => a.department === 'Art')!
const plan = (name: string, brief: string) => JSON.stringify({ assignments: [{ name, brief }] })
const reset = () => configureCrew({ additions: [], removed: [] })

test('a native artist is included exactly once alongside Atlas without borrowing a resident identity', () => {
  const visitor = transcript('Codex', [
    JSON.stringify({ type: 'session_meta', payload: { id: 'synthetic', agent_path: '/root/nova_tech' } }),
    JSON.stringify({ type: 'event_msg', payload: { type: 'task_started' } }),
  ], 'synthetic', 10, 10)
  const office = { agents: staffing(), ready: true, missions: [] }
  const live = agentStatus(office, [visitor, ...office.agents])!
  assert.equal(live.groups.all.length, crew.length + 1)
  assert.equal(live.groups.working[0].department, 'Art')
  assert.equal(live.groups.idle.length, crew.length)
  assert.equal(live.phase, '1 active session')
  assert.equal(agentStatus(office, [])!.groups.working.length, 0)
})

test('a manager passes work to a lead, who takes a new artist mid-task without duplicate work', async t => {
  t.after(reset)
  const calls: string[] = []
  const handoffs: string[] = []
  let joined = false
  const desk = new Dispatch(undefined, async (_tool, input) => {
    const active = desk.missions[0].active!
    calls.push(active)
    if (calls.length === 1) return plan('Pixel', 'Review the color palette')
    if (active === 'office:echo') return 'Check contrast under neutral light.'
    if (active === pixel.id && !joined) {
      assert.match(input, /Check contrast under neutral light/)
      return plan('Luna', 'Review the swatches')
    }
    if (active === pixel.id) {
      assert.match(input, /Find an independent review/)
      return plan('Sora', 'Confirm the rim lighting')
    }
    if (active === 'office:luna' && !joined) {
      joined = true
      desk.changeRoster(nextSpecialist(pixel, desk.roster))
      assert.throws(() => desk.changeRoster({action:'remove', id:'office:luna'}), /Finish/)
    }
    return 'Reviewed.'
  })
  desk.subscribe(() => {
    const m = desk.missions[0]
    const state = staffing(m)
    const pm = state.find(a => a.id === 'office:echo')!
    if (pm.visitLead) {
      handoffs.push(pm.visitLead)
      assert.ok(agentStatus({agents:state, ready:true, missions:[m]})!.groups.meeting.includes(pm))
    }
  })
  const task = await desk.start('Look at the palette', [pixel.id], false, undefined, false, undefined, true)
  const newId = desk.roster.additions[0].id
  assert.equal(task.status, 'done')
  assert.equal(task.checkIn, undefined)
  assert.deepEqual([...new Set(handoffs)], [pixel.id])
  assert.deepEqual(task.events.filter(e => e.kind === 'handoff').map(e => [e.by,e.to]), [['office:echo',pixel.id]])
  assert.deepEqual(task.events.filter(e => e.kind === 'work').map(e => e.by), ['office:luna', newId])
  assert.equal(task.events.filter(e => e.kind === 'assign' && e.to === newId && e.by === pixel.id).length, 1)
  assert.ok(staffing(task).every(a => !a.visitLead && a.status === 'idle'))
})

test('a failed check-in keeps the approved lead assignment intact', async t => {
  t.after(reset)
  let count = 0
  const desk = new Dispatch(undefined, async (_tool, input) => {
    count++
    if (count === 1) return plan('Pixel', 'Review lighting')
    if (count === 2) throw new LocalTaskError('Synthetic failed check-in')
    if (count === 3) {
      assert.match(input, /Review lighting/)
      return plan('Luna', 'Review')
    }
    return 'Checked.'
  })
  const task = await desk.start('Look at the palette', [pixel.id], false, undefined, false, undefined, true)
  assert.equal(task.status, 'done')
  assert.equal(task.checkIn, undefined)
  assert.match(task.events.find(e => e.kind === 'handoff')!.text, /unavailable/)
})

test('a lead can scale a round from one specialist to the whole available team', () => {
  const team = crew.filter(a => a.parentAgentId === pixel.id)
  assert.ok(team.length > 2)
  const assignments = team.map(({ name, role }) => ({ name, brief: 'Check ' + role }))
  const output = JSON.stringify({ assignments: [...assignments, assignments[0]] })
  assert.equal(readPlan(output, team, false)?.jobs.length, 2)
  assert.deepEqual(readPlan(output, team, false, true)?.jobs.map(j => j.agent), team)
  const small = plan(team[0].name, 'Check layout')
  assert.equal(readPlan(small, team, false, true)?.jobs.length, 1)
  assert.equal(readPlan(small, team, true, true), undefined)
})

test('expired and unverified native observations never inflate active session counts', () => {
  const seat = { ...crew[0], id: 'visitor', status: 'working' as const, updatedAt: 1 }
  const expired = observedAgent(seat, 150001)
  assert.equal(expired.runtimeStatus, 'stale')
  assert.equal(expired.status, 'idle')
  const result = agentStatus({ ready: true, agents: [], missions: [] },
    [expired, observedAgent({ ...seat, id: 'other' }, 1000)])!
  assert.equal(result.phase, 'No active task')
  assert.equal(result.groups.working.length, 0)
})
