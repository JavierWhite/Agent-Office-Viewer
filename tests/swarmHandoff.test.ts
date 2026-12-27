import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { Dispatch } from '../server/dispatch.ts'
import { leadReply, isBlocked, speakerTask, waitingFor } from '../server/swarmHandoff.ts'
import { LocalTaskError, type Run } from '../server/runner.ts'
import { crew, staffing } from '../src/data/crew.ts'
import { atlasAgents } from '../src/engine/workflow.ts'
import { localModel } from '../src/types/atlas.ts'

const small = 'gemma4:latest'
function inventory(t: TestContext) {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9.7B' } },
    { name: small, details: { parameter_size: '7.5B' } },
  ] }))
}
function plan(input: string) {
  const options = input.split('Available people: ')[1].split('\n')[0]
  return JSON.stringify({ assignments: crew.filter(a => options.includes(a.name + ' ('))
    .map(a => ({ name: a.name, brief: 'Review ' + a.role })) })
}
const who = (input: string) => input.split(',')[0].slice('You are '.length)
const planning = (input: string) => input.includes('Available people: ')
const start = (desk: Dispatch, efficient = true) =>
  desk.start('Synthetic team exercise', [], true, undefined, true, undefined, false, efficient)

test('a lead starts in a freed slot while the other specialist still runs, without extra participants', async t => {
  inventory(t)
  let concurrent = 0, peak = 0, answered = false, byteBusy = false, seen = false
  let retries = 0
  const desk: Dispatch = new Dispatch(undefined, async (_, input, _signal, _route, phase, _quick, brief) => {
    if (planning(input)) return plan(input)
    concurrent++
    peak = Math.max(peak, concurrent)
    phase?.('generating')
    try {
      const name = who(input)
      if (name === 'Byte') {
        byteBusy = true
        await setImmediate()
        assert.ok(answered)
        byteBusy = false
      }
      if (name === 'Forge') {
        assert.ok(byteBusy)
        assert.equal(brief, 'lead-help')
        assert.match(input, /helping Nova/)
        answered = true
        return '**READY:** Use a grid.'
      }
      if (name === 'Nova') {
        assert.equal(brief, 'worker')
        if (!retries++) return 'BLOCKED: Need a layout.'
        assert.match(input, /Lead feedback: "Use a grid/)
        assert.match(input, /Need a layout/)
      }
      return 'Reviewed.'
    } finally {
      concurrent--
    }
  })
  desk.subscribe(() => {
    const m = desk.missions[0]
    if (!m.parallel?.includes('office:forge') || !m.parallel.includes('office:byte')) return
    const agents = staffing(m)
    const running = atlasAgents({ ready: true, agents, missions: [m] }).filter(a => a.runtimeStatus === 'running')
    assert.deepEqual(running.map(a => a.name).sort(), ['Byte', 'Forge'])
    assert.equal(agents.find(a => a.name === 'Nova')?.status, 'waiting')
    seen = true
  })
  const mission = await start(desk)
  assert.ok(seen)
  assert.equal(peak, 2)
  assert.equal(retries, 2)
  assert.equal(mission.status, 'done')
  assert.equal(mission.parallel, undefined)
  assert.deepEqual(desk.localRuns, [])
})

test('two simultaneous questions share one lead and named WAIT wakes at the first complete pair', async t => {
  inventory(t)
  let inLead = false
  const calls: string[] = []
  const run: Run = async (_, input) => {
    if (planning(input)) return plan(input)
    const name = who(input)
    calls.push(name)
    if (name === 'Forge') {
      assert.equal(inLead, false)
      inLead = true
      await setImmediate()
      inLead = false
      return input.includes('helping Nova') ? 'WAIT: Flux — typography' : 'READY: Use the current scale.'
    }
    if (name === 'Nova' || name === 'Byte') {
      if (!input.includes('Lead feedback:')) return 'BLOCKED: decision needed'
      if (name === 'Nova') assert.match(input, /Type specimen/)
    }
    return name === 'Flux' ? 'Type specimen' : 'Checked.'
  }
  const m = await start(new Dispatch(undefined, run))
  assert.equal(m.status, 'done')
  assert.equal(calls.filter(n => n === 'Forge').length, 2)
  assert.ok(calls.lastIndexOf('Nova') > calls.indexOf('Flux'))
  assert.ok(calls.lastIndexOf('Nova') < calls.indexOf('Vega'))
  assert.equal(m.events.filter(e => e.kind === 'work' && e.by === 'office:nova').length, 1)
})

test('plan and help retries stay on the failed turn, including later questions to that same lead', async t => {
  inventory(t)
  const plans: string[] = [], help: string[] = []
  const m = await start(new Dispatch(undefined, async (tool, input, _, route, _phase, _quick, brief) => {
    if (planning(input)) {
      if (brief === 'lead-plan' || brief === 'plan-retry') {
        assert.equal(tool, 'OpenCode')
        assert.equal(brief, plans.length === 1 ? 'plan-retry' : 'lead-plan')
        plans.push(route!.model)
        if (plans.length === 1) return 'Invalid'
      }
      return plan(input)
    }
    if (tool === 'Claude Code') {
      help.push(route!.model)
      assert.equal(route?.effort, 'low')
      assert.equal(brief, 'lead-help')
      return help.length === 1 ? 'uncertain' : 'READY: Use grid.'
    }
    if (['Nova','Byte'].includes(who(input)) && !input.includes('Lead feedback:')) return 'BLOCKED: layout?'
    return 'Done.'
  }))
  assert.equal(m.status, 'done')
  assert.equal(plans.length, 7)
  assert.deepEqual(plans.slice(0, 2), [small, localModel])
  assert.ok(plans.slice(2).every(model => model === small))
  assert.deepEqual(help, [small, localModel, small])
  assert.doesNotMatch(JSON.stringify(m), /uncertain/)
})

test('a bad fallback does not invent approval, discard the swarm or miscredit the worker', async t => {
  inventory(t)
  let turns = 0
  const m = await start(new Dispatch(undefined, async (_, input) => {
    if (planning(input)) return plan(input)
    if (who(input) === 'Nova') return 'BLOCKED: Missing input.'
    if (who(input) === 'Forge') {
      turns++
      return 'READY: go. **WAIT**: private-fragment'
    }
    return 'Completed.'
  }))
  assert.equal(turns, 2)
  assert.equal(m.status, 'blocked')
  assert.equal(m.events.filter(e => e.kind === 'work').length, crew.filter(a => a.rank === 'worker').length - 1)
  assert.ok(!m.events.some(e => e.kind === 'work' && e.by === 'office:nova'))
  assert.doesNotMatch(JSON.stringify(m), /private-fragment/)
})

test('redacted results and circular dependencies never trigger a false recovery', async t => {
  inventory(t)
  for (const circle of [true,false]) {
    const m = await start(new Dispatch(undefined, async (_, input) => {
      if (planning(input)) return plan(input)
      if (who(input) === 'Byte' && !circle) return '[redacted]'
      if (['Nova','Byte'].includes(who(input))) return input.includes('Lead feedback:') ? 'Unverified' : 'BLOCKED: dependency'
      if (who(input) === 'Forge') return input.includes('helping Nova') ? 'WAIT: Byte — report' : 'WAIT: Nova — report'
      return 'Done.'
    }))
    assert.equal(m.status, 'blocked')
    assert.ok(!m.events.some(e => e.kind === 'work' && ['office:nova','office:byte'].includes(e.by)))
    assert.doesNotMatch(JSON.stringify(m), /Unverified/)
  }
})

test('a cancelled lead releases its queue and never starts the second question or retries', async t => {
  inventory(t)
  let calls = 0
  const desk: Dispatch = new Dispatch(undefined, async (_, input) => {
    if (planning(input)) return plan(input)
    if (who(input) === 'Forge') {
      calls++
      desk.cancel(desk.missions[0].id)
      return 'READY: stale reply'
    }
    return 'BLOCKED: layout'
  })
  const m = await start(desk)
  assert.equal(m.status, 'cancelled')
  assert.equal(calls, 1)
  assert.deepEqual(desk.localRuns, [])
  assert.doesNotMatch(JSON.stringify(m), /stale reply/)
})

test('a local-only lead retry keeps the help budget and no-reasoning fallback only drops for workers', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9.7B' } },
  ] }))
  const worker: (string | undefined)[] = [], lead: (string | undefined)[] = []
  const result = await start(new Dispatch(undefined, async (_, input, _signal, _route, _report, _quick, brief) => {
    if (planning(input)) return plan(input)
    if (who(input) === 'Nova' && !input.includes('Lead feedback:')) {
      worker.push(brief)
      if (worker.length === 1) throw new LocalTaskError('Worker transport error')
      return 'BLOCKED: Choose a font'
    }
    if (who(input) === 'Forge') {
      lead.push(brief)
      if (lead.length === 1) throw new LocalTaskError('Lead transport error')
      return 'READY: Use sans serif.'
    }
    return 'Completed.'
  }))
  assert.equal(result.status, 'done')
  assert.deepEqual(lead, ['lead-help', 'lead-help'])
  assert.deepEqual(worker, ['worker', undefined])
})

test('priority handling still honors standard model settings and rejects ambiguous approval', async () => {
  const m = await start(new Dispatch(undefined, async (_, input, _signal, route, _report, quick, brief) => {
    assert.equal(route, undefined)
    assert.equal(quick, false)
    assert.equal(brief, undefined)
    if (planning(input)) return plan(input)
    if (who(input) === 'Nova') return 'BLOCKED: Need a cost estimate'
    if (who(input) === 'Forge') return 'READY: Sure. WAIT: budget pending'
    return 'Reviewed.'
  }), false)
  assert.equal(m.status, 'blocked')
  assert.doesNotMatch(JSON.stringify(m), /budget pending/)
})

test('scripts for other speakers cannot be mistaken for an actual request or decision', () => {
  const question = 'Iris must say "BLOCKED: Need a size."'
  const answer = 'Pixel should respond with “READY: use small.”'
  const goal = 'Test sizes. Preserve "READY: other example" and labels.'
  const scene = [goal, question, answer].join(' ')
  const group = [{ name: 'Ada Seven' }, { name: 'Seven' }]
  const script = 'Ada Seven must reply "WAIT: source".'
  assert.equal(speakerTask(script, 'Ada Seven', group), script)
  assert.doesNotMatch(speakerTask(script, 'Seven', group), /WAIT:/)
  const worker = speakerTask(scene, 'Iris', crew)
  const lead = speakerTask(scene, 'Pixel', crew)
  const peer = speakerTask(scene, 'Pip', crew)
  assert.ok(worker.includes(question) && !worker.includes(answer))
  assert.ok(lead.includes(answer) && !lead.includes(question))
  assert.ok(peer.includes(goal) && !peer.includes(answer) && !peer.includes(question))
  assert.equal(speakerTask('A client should say "WAIT: next".', 'Iris', crew), 'A client should say "WAIT: next".')
})

test('a confirmed decision reaches later turns with scope and author, a failed retry cannot share it', async t => {
  inventory(t)
  for (const resolved of [true, false]) {
    let later = ''
    const desk = new Dispatch(undefined, async (_, input) => {
      if (planning(input)) return plan(input)
      if (who(input) === 'Nova') {
        if (!input.includes('Lead feedback:')) return 'BLOCKED: Need spacing'
        return resolved ? 'Layout specified.' : 'BLOCKED: missing additional input'
      }
      if (who(input) === 'Forge') return 'READY: Keep a margin of 8.'
      if (who(input) === 'Flux') later = input
      return 'Reviewed.'
    })
    const m = await start(desk)
    assert.equal(m.status, resolved ? 'done' : 'blocked')
    assert.equal(later.includes('Keep a margin of 8.'), resolved)
    if (resolved) assert.match(later, /"lead":"Forge","worker":"Nova","scope":/)
  }
})

test('specialists echoing a lead status do not earn credit, release dependencies or publish decisions', async t => {
  inventory(t)
  for (const line of ['WAIT: missing input', '**READY:** use 48pt', '"READY: use 48pt"']) {
    let seen = false
    const desk = new Dispatch(undefined, async (_, input) => {
      if (planning(input)) return plan(input)
      if (who(input) === 'Nova') return input.includes('Lead feedback:') ? line : 'BLOCKED: Need size'
      if (who(input) === 'Byte') return line
      if (who(input) === 'Forge') return 'READY: use 48pt'
      if (input.includes('48pt')) seen = true
      return 'Reviewed.'
    })
    const m = await start(desk)
    assert.equal(m.status, 'blocked')
    assert.equal(seen, false)
    assert.ok(!m.events.some(e => e.kind === 'work' && ['office:nova','office:byte'].includes(e.by)))
  }
})

test('only a single usable lead reply unlocks a retry', () => {
  assert.deepEqual(leadReply('"READY: Keep it."', ''), { ready: true, text: 'READY: Keep it.' })
  for (const invalid of ['READY:', 'READY: …', 'READY: yes\nWAIT: no', 'READY: **WAIT**: no', 'READY: [redacted]', 'An example READY: go'])
    assert.equal(leadReply(invalid, ''), undefined)
  assert.ok(isBlocked('**BLOCKED:** missing scope'))
  assert.ok(isBlocked('Checking the layout. BLOCKED: need spacing'))
  assert.deepEqual(waitingFor('WAIT: Byte, Flux — shortlist', crew), ['office:byte', 'office:flux'])
  assert.deepEqual(waitingFor('WAIT: AnotherPerson — shortlist', crew), [])
})
