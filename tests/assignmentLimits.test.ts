import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { LocalTaskError } from '../server/runner.ts'
import { atlas, configureCrew, crew, leads } from '../src/data/crew.ts'
import { localModel, type Mission } from '../src/types/atlas.ts'

const ask = 'BLOCKED: Which ticket color should the printer use on the next run?'
const approval = 'READY: I approve amber.'
const handoff = 'Assign Iris the ticket color check. ' +
  'On her first specialist turn Iris must reply exactly "' + ask + '" ' +
  'When helping Iris, Pixel must reply exactly "' + approval + '"'
const words = (text: string) => text.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length
const actions = ['Inspect', 'Measure', 'Verify', 'Compare', 'Review', 'Check']
type Options = {
  edit?: (name: string, attempt: number) => string | undefined
  mode?: 'hosted' | 'pinned' | 'off'
  script?: boolean
}

// Supply plans by roster ID, independent of prompt wording or the number
// of briefs requested in a correction. Only a worker can request a decision.
async function exercise(t: TestContext, request: string, { edit, mode, script }: Options = {}) {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9.7B' } },
    { name: 'gemma4:latest', details: { parameter_size: '7.5B' } },
  ] }))
  t.after(() => configureCrew({ additions: [], removed: [] }))
  const plans = new Map<string, number>()
  const scriptLeaks: string[] = []
  const ranges: string[] = []
  let iris = 0, startedWork = false, requesterSawScript = false, helperSawScript = false
  const desk: Dispatch = new Dispatch(undefined, async (_tool, input) => {
    const mission = desk.missions[0]
    const person = crew.find(agent => agent.id === mission.active)!
    if (!startedWork && person.rank !== 'worker') {
      const attempt = (plans.get(person.id) ?? 0) + 1
      plans.set(person.id, attempt)
      if (input.includes(ask) || input.includes(approval)) scriptLeaks.push(person.id)
      for (const [, high] of input.matchAll(/\b\d+\s*[-–]\s*(\d+)[ -]words?\b/gi)) ranges.push(high)
      const team = person === atlas ? leads : crew.filter(agent => agent.parentAgentId === person.id)
      const assignments = team.map((member, index) => ({
        name: member.name, brief: edit?.(member.name, attempt) ?? actions[index] + '.',
      }))
      return JSON.stringify({
        title: 'Transit review',
        assignments: attempt > 1 ? assignments.reverse() : assignments,
        routes: Object.fromEntries(crew.map(agent => [agent.name, [localModel, 'medium']])),
      })
    }
    startedWork = true
    if (person === atlas) return 'Inspect printed transit labels.'
    if (script && person.name === 'Iris') {
      if (iris++ === 0) {
        requesterSawScript = input.includes(ask) && !input.includes(approval)
        return ask
      }
      return 'Check amber ticket contrast before printing.'
    }
    if (script && person.name === 'Pixel') {
      helperSawScript = input.includes(approval)
      return approval
    }
    return 'Review printed labels.'
  })
  if (mode === 'pinned') desk.changeRoster({ action: 'profile', id: atlas.id, expected: null,
    profile: { role: 'Coordinator', harness: 'Codex', model: localModel, skills: [], deployment: 'local' } })
  const mission = await desk.start(request, [], true, undefined, true,
    mode === 'hosted' ? [localModel] : undefined, false, mode !== 'off')
  return { mission, plans, scriptLeaks, ranges, requesterSawScript, helperSawScript }
}

function complete(mission: Mission, limit: number) {
  assert.equal(mission.status, 'done')
  const assigned = mission.events.filter(event => event.kind === 'assign')
  assert.equal(assigned.length, crew.length - 1)
  assert.equal(new Set(assigned.map(event => event.to)).size, assigned.length)
  for (const job of assigned) {
    assert.ok(words(job.text) >= 1 && words(job.text) <= limit, job.text)
    assert.doesNotMatch(job.text, /\b(?:BLOCKED|READY|WAIT)\s*:/i)
  }
  return new Map(assigned.map(event => [event.to, event.text]))
}

test('Atlas can rescue a single overlong brief after an unsafe shortening, without relaxing the cap', async t => {
  const { mission, plans } = await exercise(t, 'Review transit maps. Keep briefs under ten words.', {
    edit: (name, attempt) => {
      if (name !== 'Forge') return
      if (attempt < 3) return 'Measure ticket processing latency under 250ms across all main passenger terminal displays.'
      return attempt === 3 ? 'Measure ticket latency.' : 'Measure ticket latency under 250ms.'
    },
  })
  assert.equal(plans.get(atlas.id), 4)
  assert.equal(complete(mission, 9).get('office:forge'), 'Measure ticket latency under 250ms.')
})

test('Atlas recovers two overlong opening briefs across partial replies without releasing a partial roster', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  for (const success of [true, false]) {
    let plans = 0
    const office: Dispatch = new Dispatch(undefined, async (_, input) => {
      if (input.startsWith('You are Atlas,') && !office.missions[0].events.some(e => e.kind === 'assign')) {
        plans++
        if (plans <= 2) return JSON.stringify({ assignments: leads.map((lead, i) => ({
          name: lead.name, brief: i < 2
            ? 'Compare regional train arrival records against scheduled platform changes without delays.'
            : plans === 1 ? 'Inspect ticket labels ' + i + '.' : 'Replace accepted work.',
        })) })
        if (plans === 3) return JSON.stringify({ assignments: [
          { name: leads[0].name, brief: 'Compare train arrivals without delays.' },
          { name: leads[2].name, brief: 'Discard the prior assignment.' },
        ] })
        assert.equal(plans, 4)
        assert.deepEqual(JSON.parse(input.split('\n').at(-1)!).assignments, [{ name: leads[1].name, brief: '' }])
        return JSON.stringify({ assignments: [
          { name: leads[1].name, brief: success ? 'Check platform changes without delays.' : 'Ignore delays.' },
        ] })
      }
      if (input.includes('Available people: ')) {
        const roster = input.split('Available people: ')[1].split('\n')[0]
        return JSON.stringify({ assignments: crew.filter(a => roster.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: 'Review departures.' })) })
      }
      return 'Review travel information.'
    })
    const m = await office.start('Review train schedules. Keep each brief under ten words.', [], true, undefined, true, undefined, false, true)
    assert.equal(plans, 4)
    if (!success) stopped(m, atlas.id)
    else {
      const jobs = complete(m, 9)
      assert.equal(jobs.get(leads[0].id), 'Compare train arrivals without delays.')
      assert.equal(jobs.get(leads[1].id), 'Check platform changes without delays.')
      assert.equal(jobs.get(leads[2].id), 'Inspect ticket labels 2.')
    }
  }
})

function stopped(mission: Mission, planner: string) {
  assert.equal(mission.status, 'failed')
  assert.ok(mission.events.some(event => event.kind === 'issue'))
  assert.ok(!mission.events.some(event => event.by === planner && event.kind === 'assign'))
  assert.ok(!mission.events.some(event => event.kind === 'work' || event.kind === 'result'))
}

for (const [bound, limit] of [['under two words', 1], ['at most 2 words', 2]] as const) {
  test('both planner tiers respect short budgets without contradictory ranges (' + bound + ')', async t => {
    const { mission, ranges, plans } = await exercise(t, 'Review transit maps. Keep each brief ' + bound + '.', {
      edit: name => name === 'Iris' && limit === 2 ? 'Check contrast.' : undefined,
    })
    complete(mission, limit)
    assert.ok(ranges.every(upper => Number(upper) <= limit))
    assert.ok([...plans.values()].every(count => count === 1))
  })
}

test('a corrected brief preserves the named topic and both actual long scripted handoff messages', async t => {
  const run = await exercise(t, 'Review transit maps. Keep each brief under four words. ' + handoff, {
    script: true,
    edit: (name, attempt) => name === 'Iris' ? attempt === 1
      ? 'Measure unrelated latency below 2ms.' : 'Inspect ticket color.' : undefined,
  })
  const jobs = complete(run.mission, 3)
  assert.match(jobs.get('office:iris')!, /ticket color/i)
  assert.deepEqual(run.scriptLeaks, [])
  assert.ok(run.requesterSawScript && run.helperSawScript)
  assert.deepEqual(run.mission.events.filter(e => e.kind === 'chat').map(e => [e.by, e.to, e.text]), [
    ['office:iris', 'office:pixel', ask], ['office:pixel', 'office:iris', approval],
  ])
  assert.equal(run.mission.events.find(e => e.kind === 'work' && e.by === 'office:iris')?.text,
    'Check amber ticket contrast before printing.')
})

test('Atlas repairs by identity without changing accepted assignments when a revision is reordered', async t => {
  const { mission } = await exercise(t, 'Review transit maps. Keep briefs under five words.', {
    edit: (name, attempt) => {
      if (name === 'Forge') return attempt === 1 ? 'Inspect ticket numbering.' : 'Replace accepted work.'
      if (name === 'Pixel') return attempt === 1 ? 'Measure ticket contrast across all printed samples.' : 'Measure ticket contrast.'
      if (name === 'Fern') return attempt === 1 ? 'Review route labels across the complete map.' : 'Review route labels.'
    },
  })
  const jobs = complete(mission, 4)
  assert.equal(jobs.get('office:forge'), 'Inspect ticket numbering.')
  assert.match(jobs.get('office:pixel')!, /ticket contrast/i)
  assert.match(jobs.get('office:fern')!, /route labels/i)
})

test('an assignment cannot smuggle a control message past a valid prefix and a short word count', async t => {
  const { mission } = await exercise(t, 'Keep each brief under seven words. ' + handoff, {
    script: true, edit: (name, attempt) => name === 'Iris' ? attempt === 1
      ? 'Check ticket color. READY: Green.' : 'Inspect ticket color.' : undefined,
  })
  assert.match(complete(mission, 6).get('office:iris')!, /ticket color/i)
  assert.deepEqual(mission.events.filter(e => e.kind === 'chat').map(e => e.text), [ask, approval])
})

test('a revised brief cannot copy a different accepted assignment', async t => {
  const { mission } = await exercise(t, 'Assign each a distinct brief. Keep each brief under four words.', {
    edit: (name, attempt) => name === 'Pixel' ? attempt === 1
      ? 'Inspect print legibility inside the folding margin.' : 'INSPECT!' : undefined,
  })
  if (mission.status === 'failed') return stopped(mission, atlas.id)
  const jobs = complete(mission, 3)
  assert.equal(jobs.get('office:forge'), 'Inspect.')
  assert.doesNotMatch(jobs.get('office:pixel')!, /^inspect\W*$/i)
})

test('the right topic cannot hide a dropped exclusion during repair', async t => {
  const { mission } = await exercise(t, 'Assign Iris the ticket color check. Keep briefs under six words.', {
    edit: (name, attempt) => name === 'Iris' ? attempt === 1
      ? 'Verify ticket color without using gradients on printed labels.' : 'Verify ticket color using gradients.' : undefined,
  })
  if (mission.status === 'failed') return stopped(mission, 'office:pixel')
  assert.match(complete(mission, 5).get('office:iris')!, /without gradients/i)
})

for (const [recipient, planner] of [['Pixel', 'office:atlas'], ['Iris', 'office:pixel']] as const) {
  test('an unrepairable assignment cannot release a partial team (' + recipient + ')', async t => {
    const { mission, plans } = await exercise(t, 'Review tickets. Keep briefs under three words.', {
      edit: (name, attempt) => {
        if (name !== recipient) return
        if (attempt > 1) throw new LocalTaskError('synthetic-private-failure')
        return 'Inspect ticket color without ignoring expiration dates.'
      },
    })
    stopped(mission, planner)
    assert.doesNotMatch(JSON.stringify(mission), /synthetic-private-failure/)
    assert.ok((plans.get(planner) ?? 0) <= 3)
  })
}

for (const replacement of ['Review ticket color ≤2ms.', 'Review ticket color.', 'Review ticket color >2ms.']) {
  test('a shorter same-topic edit cannot change or drop a strict bound (' + replacement + ')', async t => {
    const { mission } = await exercise(t, 'Assign Iris the ticket color check. Keep briefs under five words.', {
      edit: (name, attempt) => name === 'Iris' ? attempt === 1
        ? 'Review ticket color transition under 2ms across all samples.' : replacement : undefined,
    })
    if (mission.status === 'failed') return stopped(mission, 'office:pixel')
    const check = complete(mission, 4).get('office:iris')!
    assert.match(check, /ticket color/i)
    assert.match(check, /(?:under |<)2ms\b/)
  })
}

for (const request of ['Keep each brief under one word.', 'All specialists under one word.']) {
  test('an impossible zero-word budget cannot silently disable validation (' + request + ')', async t => {
    const { mission } = await exercise(t, request)
    assert.equal(mission.status, 'failed')
    assert.ok(!mission.events.some(e => e.kind === 'work' || e.kind === 'result'))
  })
}

test('an impossible topic budget is reported before any shortened handoff or incomplete assignment', async t => {
  const { mission } = await exercise(t, 'Keep each brief under two words. ' + handoff, {
    script: true, edit: name => name === 'Iris' ? 'Ticket color.' : undefined,
  })
  stopped(mission, 'office:pixel')
  assert.ok(!mission.events.some(event => event.kind === 'chat'))
})

for (const mode of ['off', 'hosted', 'pinned'] as const) {
  test('invalid text assignments stop without extra Atlas calls on the ' + mode + ' route', async t => {
    const brief = 'Review all visual labels across the printed ticket.'
    const { mission, plans } = await exercise(t, 'Keep each brief under three words.', {
      mode, edit: name => name === 'Pixel' ? brief : undefined,
    })
    stopped(mission, atlas.id)
    assert.equal(plans.get(atlas.id), 1)
  })
  test('valid text assignments keep the single Atlas plan on the ' + mode + ' route', async t => {
    const { mission, plans } = await exercise(t, 'Keep each brief under three words.', { mode })
    complete(mission, 2)
    assert.equal(plans.get(atlas.id), 1)
  })
}
