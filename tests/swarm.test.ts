import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Dispatch } from '../server/dispatch.ts'
import { atlasAgents } from '../src/engine/workflow.ts'
import { crew, staffing } from '../src/data/crew.ts'
import { localModel, managerModel } from '../src/types/atlas.ts'
import { LocalTaskError, type Run } from '../server/runner.ts'

function assignment(input: string) {
  const options = input.split('Available people: ')[1].split('\n')[0]
  const names = crew.filter((a) => options.includes(a.name + ' ('))
  const team = input.includes('Assign exactly') ? names : names.slice(0, 1)
  return JSON.stringify({
    title: 'Follow-up',
    assignments: team.map((a) => ({ name: a.name, brief: 'Single contribution by ' + a.name })),
  })
}
test('escalating just the selected running task preserves completed work, then recruits each missing specialist once', async () => {
  let running = 0,
    peak = 0,
    requested = false
  const runner: Run = async (_, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    running++
    peak = Math.max(peak, running)
    await new Promise((resolve) => setImmediate(resolve))
    running--
    return input.includes('Swarming') ? 'Collaborating' : 'Result'
  }
  const office = new Dispatch(undefined, runner)
  let concurrent = false
  office.subscribe(() => {
    const m = office.missions[0]
    if (staffing(m).filter((a) => a.status === 'working').length === 2) concurrent = true
    if (!requested && m.events.at(-1)?.kind === 'work') {
      requested = true
      assert.equal(office.swarm('wrong-task'), false)
      assert.equal(office.swarm(m.id), true)
      assert.equal(office.swarm(m.id), false)
    }
  })
  const m = await office.start('Synthetic task', ['office:forge'])
  assert.equal(m.status, 'done')
  assert.equal(m.swarm, 'active')
  assert.equal(m.parallel, undefined)
  assert.equal(peak, 2)
  assert.ok(concurrent)
  const workers = m.events.filter((e) => e.kind === 'work')
  assert.equal(workers.length, 18)
  assert.equal(new Set(workers.map((e) => e.by)).size, 18)
  assert.equal(m.events.filter((e) => e.kind === 'assign').length, 24)
  assert.equal(office.swarm(m.id), false)
})
test('a new project swarm shares staged text across workers while preserving the approval boundary', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'office-swarm-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'code')
  mkdirSync(path)
  let workers = 0
  const runner: Run = async (_, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    if (!input.includes('Current files:')) return 'Team report'
    if (workers++) assert.match(input, /shared document/)
    return JSON.stringify({
      summary: 'Reviewed',
      edits: workers === 1 ? [{ path: 'intro.md', before: '', after: 'shared document' }] : [],
    })
  }
  const office = new Dispatch(join(dir, 'reports'), runner)
  const m = await office.start('Write intro and review it', [], false, { path, test: 'none' }, true)
  assert.equal(m.status, 'review')
  assert.equal(workers, 18)
  assert.equal(existsSync(join(path, 'intro.md')), false)
  const r = office.review(m.id)
  assert.equal(r.files.length, 1)
  office.decide(m.id, r.token, 'reject')
  assert.equal(existsSync(join(path, 'intro.md')), false)
})
test('a blocked reviewer gets completed contributions from later pairs and can finish the same task', async () => {
  let retry = ''
  let prior = ''
  const office = new Dispatch(undefined, async (_tool, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    if (input.startsWith('You are Nova,')) {
      if (!input.includes('Lead feedback:')) return 'BLOCKED: I need the shortlist.'
      retry = input
      return 'Reviewed the complete shortlist.'
    }
    if (input.startsWith('You are Vega,')) {
      prior = input
      return 'Last candidate: Bean.'
    }
    if (input.startsWith('You are Byte,')) return 'First candidate: Latte.'
    return 'Independent contribution.'
  })
  const task = await office.start('Name a coffee robot.', [], false, undefined, true)
  assert.equal(task.status, 'done')
  assert.match(prior, /First candidate: Latte/)
  assert.match(retry, /Last candidate: Bean/)
  assert.equal(task.events.filter((e) => e.kind === 'work').length, 18)
  assert.equal(task.events.filter((e) => e.kind === 'chat').length, 2)
  assert.equal(task.events.at(-1)?.kind, 'result')
})

test('Atlas reports recorded authors, never guesses an author from model text or completion order', async () => {
  const desk = new Dispatch(undefined, async (tool, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    if (tool === 'Codex') {
      assert.doesNotMatch(input, /Vega delivered|Orion delivered/)
      return 'MochaBot wins. It came from **Orion**’s shortlist. Pixel art works well.'
    }
    if (input.startsWith('You are Vega,')) return 'Final shortlist: MochaBot, DripDrop.'
    if (input.startsWith('You are Orion,')) return 'Verified accessibility.'
    return 'Ready for review.'
  })
  const task = await desk.start('Name a robot', [], false, undefined, true)
  const report = task.events.at(-1)!.text
  assert.match(report, /MochaBot wins\. Pixel art works well\./)
  assert.doesNotMatch(report, /Orion.*shortlist/)
  assert.match(report, /Vega submitted “Final shortlist: MochaBot, DripDrop.”/)
  assert.match(report, /Orion submitted “Verified accessibility.”/)
  assert.equal(report.match(/ submitted “/g)?.length, 18)
})

test('file owners edit first and the remaining specialists review the actual staged content', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'office-owners-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let reviews = 0
  const desk = new Dispatch(undefined, async (tool, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    if (tool === 'Codex') return 'Orion wrote the file. Check the result.'
    if (input.startsWith('You are Vega,')) {
      return JSON.stringify({
        summary: 'Staged a label.',
        edits: [{ path: 'title.txt', before: '', after: 'New label' }],
      })
    }
    assert.match(input, /Read-only review/)
    assert.match(input, /New label/)
    reviews++
    return 'Reviewed the label.'
  })
  const task = await desk.start(
    'Write a label',
    [],
    false,
    { path: dir, test: 'none', owners: { 'title.txt': 'office:vega' } },
    true,
  )
  assert.equal(task.status, 'review')
  assert.equal(reviews, 17)
  const result = task.events.find((e) => e.kind === 'result')!.text
  assert.match(result, /Vega · Created title.txt in the working copy\./)
  assert.doesNotMatch(result, /Orion wrote/)
  assert.equal(existsSync(join(dir, 'title.txt')), false)
  await assert.rejects(
    new Dispatch().start(
      'Bad scope',
      [],
      false,
      { path: dir, test: 'none', owners: { '../title.txt': 'office:vega' } },
      true,
    ),
  )
})
test('a local CLI interruption retries only that swarm turn', async () => {
  let attempts = 0
  const desk = new Dispatch(undefined, async (_, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    if (input.startsWith('You are Byte,') && !attempts++) throw new LocalTaskError('Temporary interruption')
    return 'Ready'
  })
  const m = await desk.start('Check the package', [], false, undefined, true)
  assert.equal(m.status, 'done')
  assert.equal(attempts, 2)
  assert.equal(m.events.filter((event) => event.kind === 'work').length, 18)
})
test('GPT-6 assigns verified local models and effort without receiving project contents', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'office-routes-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const routes = Object.fromEntries(
    crew.slice(1).map((a) => [a.name, [a.rank === 'lead' ? localModel : 'gemma4:latest', 'medium']]),
  )
  const seen = new Set<string>()
  const desk = new Dispatch(undefined, async (tool, input, _, route) => {
    const person = crew.find((a) => input.startsWith('You are ' + a.name + ','))!
    seen.add(person.id)
    if (tool === 'Codex') {
      assert.equal(route?.model, managerModel)
      assert.doesNotMatch(input, /internal-note|PRIVATE CONTENT|PRIVATE REVIEW/)
      return input.includes('Available people: ')
        ? JSON.stringify({ ...JSON.parse(assignment(input)), routes })
        : 'Ready for review.'
    }
    assert.equal(route?.effort, 'medium')
    if (tool === 'Claude Code') {
      assert.equal(route?.model, localModel)
      return assignment(input)
    }
    assert.equal(route?.model, 'gemma4:latest')
    return person.name === 'Nova'
      ? JSON.stringify({
          summary: 'Staged file.',
          edits: [{ path: 'internal-note.txt', before: '', after: 'PRIVATE CONTENT' }],
        })
      : 'PRIVATE REVIEW'
  })
  const m = await desk.start(
    'Create a note',
    [],
    false,
    { path: dir, test: 'none', owners: { 'internal-note.txt': 'office:nova' } },
    true,
    [localModel, 'gemma4:latest'],
  )
  assert.equal(m.status, 'review')
  assert.equal(seen.size, 25)
  const team = staffing(m)
  assert.equal(team[0].modelType, 'cloud')
  assert.equal(team.filter((a) => a.modelType === 'local').length, 24)
  assert.equal(team.find((a) => a.id === 'office:nova')?.model, 'gemma4:latest')
})
test('a model route outside the server inventory cannot start any specialist', async () => {
  const desk = new Dispatch(undefined, async (tool, input) => {
    assert.equal(tool, 'Codex')
    const plan = JSON.parse(assignment(input))
    const routes = Object.fromEntries(crew.map((a) => [a.name, ['remote-model', 'low']]))
    return JSON.stringify({ ...plan, routes })
  })
  const result = await desk.start('Check scope', [], false, undefined, true, [localModel])
  assert.equal(result.status, 'failed')
  assert.equal(result.events.filter((e) => e.kind === 'assign').length, 0)
})

test('leads answer at the pair boundary, READY retries now and WAIT still sees later work', async () => {
  let nova = 0, byte = 0
  const calls: string[] = []
  const office = new Dispatch(undefined, async (_, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    const name = input.split(',')[0].slice('You are '.length)
    calls.push(name)
    if (name === 'Nova') return ++nova === 1 ? 'BLOCKED: choose a palette' : 'Palette selected'
    if (name === 'Byte') {
      if (++byte === 1) return 'BLOCKED: need a shortlist'
      return input.includes('Last candidate') ? 'Shortlist checked' : 'BLOCKED: no list'
    }
    if (name === 'Forge') return input.includes('choose a palette') ? 'READY: use blue' : 'WAIT: shortlist'
    if (name === 'Vega') return 'Last candidate'
    return 'Reviewed'
  })
  const disagreements: string[] = []
  office.subscribe(() => {
    const m = office.missions[0]
    const agents = staffing(m)
    const snapshot = atlasAgents({ missions: [m], ready: true, agents })
    const running = snapshot.filter(a => a.runtimeStatus === 'running').map(a => a.id).sort()
    const working = agents.filter(a => a.status === 'working').map(a => a.id).sort()
    if (running.join() !== working.join()) disagreements.push(running + ' vs ' + working)
  })
  const m = await office.start('Synthetic paired review', [], false, undefined, true)
  assert.equal(m.status, 'done')
  assert.deepEqual(disagreements, [])
  assert.equal(calls.filter(n => n === 'Forge').length, 2)
  assert.equal(nova, 2)
  assert.equal(byte, 2)
  assert.ok(calls.lastIndexOf('Forge') < calls.indexOf('Flux'))
  assert.ok(calls.lastIndexOf('Nova') < calls.indexOf('Flux'))
  assert.ok(calls.lastIndexOf('Byte') > calls.indexOf('Vega'))
  const participants = atlasAgents({ missions: [m], ready: true, agents: staffing(m) })
  assert.equal(participants.length, crew.length)
  assert.ok(participants.every(a => a.runtimeStatus === 'completed'))
})

test('a pair failing together records both actual workers and keeps raw errors private', async () => {
  const desk = new Dispatch(undefined, async (_, input) => {
    if (input.includes('Available people: ')) return assignment(input)
    throw new Error('synthetic-internal-exception')
  })
  const task = await desk.start('Exercise failed workers', [], false, undefined, true)
  assert.equal(task.status, 'failed')
  const snapshot = atlasAgents({ ready: true, agents: staffing(task), missions: [task] })
  const failed = snapshot.filter(a => a.runtimeStatus === 'failed')
  assert.deepEqual(failed.map(a => a.name).sort(), ['Byte', 'Nova'])
  assert.ok(!JSON.stringify(task).includes('synthetic-internal-exception'))
})
