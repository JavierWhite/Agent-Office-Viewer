import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { crew } from '../src/data/crew.ts'
import { Dispatch } from '../server/dispatch.ts'
import { keepsRequestedLimits, wordCount, submissionKey, swarmFormat } from '../server/swarmFormat.ts'
import { localModel } from '../src/types/atlas.ts'

test('budget parsing keeps assignments, specialist responses and final answers separate', () => {
  assert.deepEqual(swarmFormat('Assignments under 10 words and specialist responses at most 11 words. Final checklist under 45 words.'),
    { brief: 9, worker: 11, final: 44, checklist: true })
  assert.equal(swarmFormat('Each response maximum 5 words. Workers under ten words.').worker, 5)
  assert.equal(swarmFormat('Aim for a checklist. Each check under one word.').worker, -1)
  assert.deepEqual(swarmFormat('Atlas summarizes the workers’ findings in a final checklist under 30 words.'),
    { brief: 0, worker: 0, final: 29, checklist: true })
  assert.equal(swarmFormat('Schedule in under two days.').brief, 0)
})

test('repair a wrong assignment topic without dropping a threshold given by the user', () => {
  const battery = (value: string) => keepsRequestedLimits('Check battery at 5V.', 'Inspect labels at 20V.', value)
  assert.equal(battery('Inspect battery at 90V.'), false)
  assert.equal(battery('Inspect battery at 5V.'), true)
  assert.equal(battery('Inspect battery at 5V and 90V.'), false)
  assert.equal(keepsRequestedLimits('Never exceed 3ms.', 'Never run over 3ms.', 'Run fast.'), false)
  assert.equal(keepsRequestedLimits('Review ticket color.', 'Measure latency below 2ms.', 'Check ticket color.'), true)
})

test('duplicates ignore styling and inspection verbs but keep mathematical meaning', () => {
  const key = (s: string) => submissionKey(s, true)
  assert.equal(key('- CHECK line spacing!'), key('Verify **line spacing**.'))
  assert.equal(key('Compare line spacing'), key('Observe line spacing.'))
  assert.notEqual(key('Confirm latency >20ms.'), key('Confirm latency <20ms.'))
  assert.notEqual(key('Check ratio 2:1.'), key('Check ratio 2.1.'))
  assert.notEqual(key('Check scale +10%.'), key('Check scale -10%.'))
})

for (const unique of [false, true]) {
  test('agreement on a short answer is allowed unless distinct briefs are required (' + unique + ')', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
    const desk = new Dispatch(undefined, async (_tool, input) => {
      if (!input.includes('Available people: ')) return 'Yes.'
      const team = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ assignments: crew.filter(a => team.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: 'Check this.' })) })
    })
    const task = (unique ? 'Create distinct briefs. ' : '') + 'Each worker must answer yes or no in at most one word.'
    const mission = await desk.start(task, [], true, undefined, true, undefined, false, true)
    assert.equal(mission.status, unique ? 'failed' : 'done')
    assert.equal(mission.events.filter(e => e.kind === 'work').length, unique ? 0 : crew.filter(a => a.rank === 'worker').length)
  })
}

async function pair(t: TestContext, outcome: 'distinct' | 'duplicate' | 'long') {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  let retries = 0
  const desk = new Dispatch(undefined, async (_tool, input) => {
    const actor = input.split(',')[0].slice('You are '.length)
    if (input.includes('Available people: ')) {
      const team = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ assignments: crew.filter(a => team.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: 'Inspect print layout.' })) })
    }
    if (actor === 'Atlas') return 'Review page borders.'
    if (actor === 'Nova' || actor === 'Byte') {
      if (input.includes('Another specialist already provided')) {
        retries++
        if (retries === 1) return 'Verify line spacing!'
        if (outcome === 'distinct') return 'Inspect word breaks.'
        if (outcome === 'long') return 'Inspect line spacing along every page margin.'
      }
      return 'Check line spacing.'
    }
    return 'Review row ' + crew.findIndex(a => a.name === actor) + '.'
  })
  const mission = await desk.start('Review forms. Assignments under 5 words. Specialists under five words. Final checklist.',
    [], true, undefined, true, undefined, false, true)
  return { mission, retries }
}

for (const outcome of ['distinct', 'duplicate', 'long'] as const) {
  test('simultaneous matching checks use bounded, revalidated repairs (' + outcome + ')', async t => {
    const { mission, retries } = await pair(t, outcome)
    const accepted = outcome === 'distinct'
    assert.equal(retries, 2)
    assert.equal(mission.status, accepted ? 'done' : 'blocked')
    const work = mission.events.filter(e => e.kind === 'work')
    assert.equal(work.length, crew.filter(a => a.rank === 'worker').length - (accepted ? 0 : 1))
    assert.equal(new Set(work.map(e => submissionKey(e.text, true))).size, work.length)
    assert.equal(work.filter(e => e.text === 'Check line spacing.').length, 1)
    assert.ok(work.every(e => wordCount(e.text) <= 4))
    assert.ok(mission.events.filter(e => e.kind === 'assign').every(e => wordCount(e.text) <= 4))
    const rejected = mission.events.find(e => e.kind === 'issue' && /duplicate/i.test(e.text))
    assert.equal(!!rejected, !accepted)
    if (rejected) assert.ok(!work.some(e => e.by === rejected.by))
  })
}

test('separate partial corrections can resolve all invalid IDs without resetting accepted assignments', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  let plans = 0
  const desk = new Dispatch(undefined, async (_tool, input) => {
    const actor = input.split(',')[0].slice('You are '.length)
    if (actor === 'Atlas' && plans++ === 1) return JSON.stringify({ assignments: [
      { name: 'Helm', brief: 'Review delivery.' }, { name: 'Forge', brief: 'Ignore original.' },
    ] })
    if (input.includes('Shortening') || input.includes('Preserve each assignment')) return JSON.stringify({
      assignments: [{ name: 'Pixel', brief: 'Check color.' }],
    })
    if (input.includes('Available people: ')) {
      const team = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ assignments: crew.filter(a => team.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: a.name === 'Pixel' ? 'Check color across panels.' :
          a.name === 'Helm' ? 'Review delivery across departments.' : 'Review labels.' })) })
    }
    return 'Inspect details.'
  })
  const mission = await desk.start('Keep each assignment under four words.', [], true, undefined, true, undefined, false, true)
  assert.equal(mission.status, 'done')
  const jobs = mission.events.filter(e => e.kind === 'assign')
  assert.equal(jobs.find(e => e.to === 'office:forge')?.text, 'Review labels.')
  assert.equal(jobs.find(e => e.to === 'office:helm')?.text, 'Review delivery.')
  assert.equal(jobs.find(e => e.to === 'office:pixel')?.text, 'Check color.')
  assert.ok(jobs.every(e => wordCount(e.text) <= 3))
})
