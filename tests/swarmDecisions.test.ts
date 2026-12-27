import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { invocation, LocalTaskError } from '../server/runner.ts'
import { missingChoice, namedLeadLine, submittedChecklist, wordCount } from '../server/swarmFormat.ts'
import { configureCrew, crew } from '../src/data/crew.ts'
import { localModel } from '../src/types/atlas.ts'

const rehearsal = 'Prepare checks for a printer queue. Assign Nova the paper size check. ' +
  'On her first specialist turn Nova must reply exactly "BLOCKED: Need paper size." ' +
  'When helping, Forge must reply exactly "READY: I approve A4." ' +
  'Workers under twelve words. Atlas gives a final checklist under 35 words.'

test('the lead planner cannot copy a scripted status into a brief, and a safe edit preserves both constraints and the confirmed choice', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9B' } },
    { name: 'gemma4:latest', details: { parameter_size: '7B' } },
  ] }))
  let summaries = 0
  let questions = 0
  const desk = new Dispatch(undefined, async (_tool, input, _signal, _route, _report, quick) => {
    const name = input.split(',')[0].slice('You are '.length)
    if (input.includes('Available people: ')) {
      assert.doesNotMatch(input, /BLOCKED: Need paper size|READY: I approve A4/)
      if (name === 'Forge') {
        assert.ok(quick)
        assert.match(input, /Required assignment for Nova/)
        const template = JSON.parse(input.split('\n').at(-1)!)
        assert.deepEqual(template.assignments, ['Nova', 'Byte', 'Flux'].map(name => ({ name, brief: '' })))
      }
      const roster = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ title: 'Printer queue', assignments: crew.filter(a => roster.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: a.name === 'Nova' ? 'Check paper size.' : 'Review printer queue.' })) })
    }
    if (name === 'Nova') {
      if (questions++ === 0) {
        assert.match(input, /BLOCKED: Need paper size/)
        assert.doesNotMatch(input, /READY: I approve A4/)
        return 'BLOCKED: Need paper size.'
      }
      assert.match(input, /Lead feedback: "I approve A4\."/)
      return 'Check A4 paper size.'
    }
    if (name === 'Forge') {
      assert.match(input, /READY: I approve A4/)
      return 'READY: I approve A4.'
    }
    if (name === 'Atlas') {
      summaries++
      assert.match(input, /Supporting terms: \[\["a4","paper","size"\]\]/)
      assert.doesNotMatch(input, /Check A4 paper size\.|Check printer queue retries\./i)
      assert.doesNotMatch(input, /READY: I approve A4|BLOCKED: Need paper size|office:nova/)
      return 'Inspect printer queue.\nVerify document formatting.'
    }
    if (name === 'Ruby') {
      if (input.includes('Compress your own submission')) return 'Check jobs within 2ms.'
      if (input.includes('Your edit lost a constraint')) return 'Check pending jobs within 25ms after submitting.'
      return 'Check every pending job against the expected time within 25ms after submitting.'
    }
    return name === 'Byte' ? 'Check printer queue retries.' : 'Check paper tray alignment ' + name + '.'
  })
  const task = await desk.start(rehearsal, [], true, undefined, true, undefined, false, true)
  assert.equal(task.status, 'done')
  assert.equal(questions, 2)
  assert.equal(summaries, 2)
  const issues = task.events.filter(e => e.kind === 'issue')
  assert.ok(!issues.some(e => e.by === 'office:ruby'))
  assert.equal(task.events.find(e => e.kind === 'work' && e.by === 'office:ruby')?.text, 'Check pending jobs within 25ms after submitting.')
  assert.ok(issues.some(e => e.by === 'office:atlas' && e.text.startsWith('Checklist assembled')))
  const answer = task.events.find(e => e.kind === 'result')!.text.split('\n\nRecorded')[0]
  assert.match(answer, /^- Check A4 paper size\./)
  assert.match(answer, /printer queue/)
  assert.ok(wordCount(answer) < 35)
  const work = task.events.filter(e => e.kind === 'work').map(e => e.text)
  assert.ok(answer.split('\n').every(line => work.includes(line.slice(2))))
})

test('a scripted request and scoped decision must both come from the correct speaker before publication', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  for (const mode of ['correct', 'wrong request', 'wrong item', 'changed limit', 'repudiated', 'interrupted', 'withdrawn']) {
    let requests = 0, replies = 0, contributions = 0, drafts = 0
    const desk: Dispatch = new Dispatch(undefined, async (_, input, _signal, _allocation, _report, _quick, turn) => {
      const name = input.split(',')[0].slice('You are '.length)
      if (input.includes('Available people: ')) {
        const roster = input.split('Available people: ')[1].split('\n')[0]
        return JSON.stringify({ assignments: crew.filter(a => roster.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: a.name === 'Nova' ? 'Check paper size.' : 'Review printer queue.' })) })
      }
      if (name === 'Forge') {
        replies++
        assert.equal(requests, 2)
        return 'READY: I approve A4.'
      }
      if (name === 'Nova') {
        if (!input.includes('Lead feedback:')) {
          if (++requests === 1) return 'READY: irrelevant'
          return mode === 'wrong request' ? 'BLOCKED: Need credentials.' : 'BLOCKED: Need paper size.'
        }
        assert.doesNotMatch(input, /BLOCKED: Need paper size/)
        assert.ok(!desk.missions[0].events.some(event => event.by === 'office:nova' && event.kind === 'work'))
        contributions++
        if (contributions === 1) return 'Forge approves A4, check that the assigned A4 paper size fits the tray within 20ms.'
        if (mode === 'interrupted') throw new LocalTaskError('unavailable')
        if (mode === 'withdrawn') { desk.cancel(desk.missions[0].id); return 'Check A4 paper fit within 20ms.' }
        if (contributions === 2 || mode === 'wrong item') return 'Check A4 envelope within 20ms.'
        if (mode === 'repudiated') return 'Reject A4 paper within 20ms.'
        return mode === 'changed limit' ? 'Check A4 paper fit within 30ms.' : 'Check A4 paper fit within 20ms.'
      }
      if (name === 'Atlas') {
        assert.equal(turn, 'atlas')
        assert.equal(input.includes('Supporting terms:'), mode === 'correct')
        if (!drafts++) throw new LocalTaskError('retry')
        return 'Inspect printer queue order.\nVerify A4 paper alignment.\nCompare page margins.'
      }
      return 'Inspect printer queue section ' + crew.findIndex(a => a.name === name) + '.'
    })
    const m = await desk.start(rehearsal + ' Check fit within 20ms.', [], true, undefined, true, undefined, false, true)
    assert.equal(m.status, mode === 'correct' ? 'done' : mode === 'withdrawn' ? 'cancelled' : 'blocked', mode)
    assert.equal(replies, mode === 'wrong request' ? 0 : 1)
    assert.equal(contributions, mode === 'wrong request' ? 0 : ['interrupted', 'withdrawn'].includes(mode) ? 2 : 3)
    assert.deepEqual(m.events.filter(e => e.kind === 'work' && e.by === 'office:nova').map(e => e.text),
      mode === 'correct' ? ['Check A4 paper fit within 20ms.'] : [])
    assert.doesNotMatch(JSON.stringify(m), /Need credentials|irrelevant|A4 envelope/)
  }
})

test('exact help is limited to one named public line with the corresponding first-turn request', () => {
  assert.equal(namedLeadLine(rehearsal, 'Nova', 'Forge'), 'READY: I approve A4.')
  assert.equal(namedLeadLine(rehearsal, 'Nova', 'Helm'), undefined)
  assert.equal(namedLeadLine(rehearsal, 'Byte', 'Forge'), undefined)
  assert.equal(namedLeadLine(rehearsal.replace('When helping,', 'When helping Byte,'), 'Nova', 'Forge'), undefined)
  assert.equal(namedLeadLine(rehearsal.replace('" Workers', '" only if allowed. Workers'), 'Nova', 'Forge'), undefined)
  assert.equal(namedLeadLine(rehearsal.replace('I approve A4.', 'token=private'), 'Nova', 'Forge'), undefined)
  assert.equal(namedLeadLine(rehearsal + ' When helping, Forge must reply exactly "WAIT: ask first."', 'Nova', 'Forge'), undefined)
})

test('mentioning a selected value in a denial does not preserve an affirmative decision', () => {
  const choices = [{ scope: 'paper size', answer: 'I approve A4.' }]
  for (const text of ['Check unapproved A4 paper.', 'A4 is not yet approved.', 'A4 approval pending.', 'Use A4 if approved.', 'Paper is not A4.']) {
    assert.ok(missingChoice(text, choices))
  }
  assert.ok(!missingChoice('Check A4 paper. Check rejected print jobs.', choices))
  const scoped = [{ ...choices[0], topic: 'paper size' }]
  assert.ok(!missingChoice('Inspect A4 paper without awaiting further approval.', scoped))
  assert.ok(missingChoice('Inspect A4 paper awaiting further approval.', scoped))
  assert.ok(missingChoice('Inspect A4 paper without awaiting approval.', scoped))
  assert.ok(missingChoice('Inspect A4 paper without awaiting further approval but request approval.', scoped))
  assert.ok(missingChoice('Reject A4 paper.', scoped))
  assert.ok(missingChoice('- Check A4 envelope.\n- Measure paper size.', scoped))
  assert.ok(!missingChoice('- Check A4 paper.\n- Inspect tray.', scoped))
  assert.ok(!missingChoice('Check unapproved A4 paper.', [{ scope: 'paper size', answer: 'Check unapproved A4 paper.' }]))
})

test('when both drafts miss, whole submissions can cover two parts of a topic separately', () => {
  const work = ['Check A4 paper.', 'Check printer connectivity.', 'Verify queue order.']
    .map((text, i) => ({ worker: String(i), text }))
  const decisions = [{ scope: 'paper size', worker: '0', answer: 'I approve A4.' }]
  const subject = ['printer', 'queue']
  assert.equal(submittedChecklist('Final checklist.', 35, work, decisions, subject),
    work.map(item => '- ' + item.text).join('\n'))
  assert.equal(submittedChecklist('Final checklist.', 35, work.slice(0, 2), decisions, subject), undefined)
})

test('two incomplete plans can cover the team or request missing IDs once without releasing partial work', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9B' } },
    { name: 'gemma4:latest', details: { parameter_size: '7B' } },
  ] }))
  const pack = (...rows: string[][]) => JSON.stringify({ assignments: rows.map(([name, brief]) => ({ name, brief })) })
  for (const mode of ['combined', 'repair', 'invalid', 'cancel']) {
    const calls: string[] = []
    const desk: Dispatch = new Dispatch(undefined, async (tool, input, _signal, allocation, phase, quick, turn) => {
      if (!input.includes('Available people: ')) return 'Review the printer tray.'
      if (input.startsWith('You are Forge,')) {
        assert.ok(!desk.missions[0].events.some(e => e.by === 'office:forge' && e.kind === 'assign'))
        calls.push(tool)
        if (quick) {
          assert.equal(turn, 'lead-plan')
          assert.equal(allocation?.model, 'gemma4:latest')
          return pack(['Nova', 'Inspect paper size.'], ['Flux', 'BLOCKED: Select tray.'])
        }
        assert.equal(turn, 'plan-retry')
        assert.deepEqual(allocation, { model: localModel, effort: 'low' })
        phase?.('generating')
        assert.equal(desk.localRuns[0]?.harness, 'OpenCode')
        if (calls.length === 2) {
          const byte = ['Byte', 'Inspect print drivers.']
          return mode === 'combined' ? pack(byte, ['Flux', 'Check printer logs.']) :
            pack(byte, ['Byte', 'Discard duplicate.'], ['Iris', 'Wrong team.'])
        }
        const remaining = JSON.parse(input.split('\n').at(-1)!)
        assert.deepEqual(remaining, { assignments: [{ name: 'Flux', brief: '' }] })
        if (mode === 'cancel') desk.cancel(desk.missions[0].id)
        return pack(['Nova', 'Do not replace.'], ['Flux', mode === 'invalid' ? 'WAIT: user' : 'Check printer logs.'])
      }
      const people = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ assignments: crew.filter(a => people.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: 'Review print quality.' })) })
    })
    const task = await desk.start('Assign Nova the paper size check. Keep briefs under seven words.',
      [], true, undefined, true, undefined, false, true)
    assert.deepEqual(calls, mode === 'combined' ? ['OpenCode', 'OpenCode'] : ['OpenCode', 'OpenCode', 'OpenCode'])
    assert.equal(task.status, mode === 'invalid' ? 'failed' : mode === 'cancel' ? 'cancelled' : 'done')
    assert.deepEqual(desk.localRuns, [])
    const jobs = task.events.filter(e => e.by === 'office:forge' && e.kind === 'assign')
    assert.deepEqual(jobs.map(e => [e.to, e.text]), task.status === 'done' ? [
      ['office:nova', 'Inspect paper size.'], ['office:byte', 'Inspect print drivers.'], ['office:flux', 'Check printer logs.'],
    ] : [])
  }
})

test('a custom automatic lead profile retains its explicit harness on an incomplete plan', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9B' } },
    { name: 'gemma4:latest', details: { parameter_size: '7B' } },
  ] }))
  t.after(() => configureCrew({ additions: [], removed: [] }))
  const calls: string[] = []
  let blocked = false, advice = false
  const office = new Dispatch(undefined, async (tool, input, _signal, route, _report, quick, turn) => {
    if (!input.includes('Available people: ')) {
      if (input.startsWith('You are Nova,') && !blocked) {
        blocked = true
        return 'BLOCKED: Need a paper size.'
      }
      if (input.startsWith('You are Forge,')) {
        advice = true
        assert.equal(turn, 'lead-advice')
        assert.ok(!invocation(tool, 'fixture', route, quick, turn).args.includes('--system-prompt'))
        return 'READY: Use A4.'
      }
      return 'Inspect the printer.'
    }
    if (input.startsWith('You are Forge,')) {
      calls.push(tool + '/' + route?.model)
      if (quick) return 'incomplete'
    }
    const people = input.split('Available people: ')[1].split('\n')[0]
    return JSON.stringify({ assignments: crew.filter(a => people.includes(a.name + ' ('))
      .map(a => ({ name: a.name, brief: 'Review print quality.' })) })
  })
  office.changeRoster({ action: 'profile', id: 'office:forge', expected: null, profile: {
    role: 'Printer lead', harness: 'Claude Code', model: localModel, deployment: 'auto', skills: [],
  } })
  const task = await office.start('Review the document print quality.', [], true, undefined, true, undefined, false, true)
  assert.equal(task.status, 'done')
  assert.ok(advice)
  assert.deepEqual(calls, ['Claude Code/gemma4:latest', 'Claude Code/' + localModel])
})

test('a second shorter attempt is bounded and still checked against the original', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  const original = 'Verify the print queue completes the first paper job within 15ms after startup.'
  for (const mode of ['fit', 'changed', 'long', 'cancel']) {
    let attempts = 0
    const office: Dispatch = new Dispatch(undefined, async (_tool, input) => {
      if (input.includes('Available people: ')) {
        const people = input.split('Available people: ')[1].split('\n')[0]
        return JSON.stringify({ assignments: crew.filter(a => people.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: 'Review print quality.' })) })
      }
      if (input.startsWith('You are Atlas,')) return 'Examine the resulting pages for legibility.'
      if (!input.startsWith('You are Pip,')) return 'Check print quality ' + input.split(',')[0].slice(8) + '.'
      attempts++
      if (attempts === 1) return original
      assert.doesNotMatch(input, /Task data:/)
      if (attempts === 2 || mode === 'long') return original
      if (mode === 'cancel') office.cancel(office.missions[0].id)
      return 'Verify first print job within ' + (mode === 'changed' ? '50ms' : '15ms') + ' after startup.'
    })
    const task = await office.start('Specialists under ten words. Deliver a final checklist.',
      [], true, undefined, true, undefined, false, true)
    assert.equal(attempts, 3)
    assert.equal(task.status, mode === 'cancel' ? 'cancelled' : mode === 'fit' ? 'done' : 'blocked')
    const text = task.events.find(e => e.kind === 'work' && e.by === 'office:pip')?.text
    assert.equal(text, mode === 'fit' ? 'Verify first print job within 15ms after startup.' :
      undefined)
    assert.equal(task.events.filter(e => e.by === 'office:pip' && e.kind === 'issue').length,
      mode === 'long' || mode === 'changed' ? 1 : 0)
  }
})

test('Claude Code retries request a low budget without changing standard routes', () => {
  const low = { model: localModel, effort: 'low' } as const
  const plan = invocation('Claude Code', 'fixture', low, false, 'plan-retry')
  assert.equal(plan.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, '1024')
  assert.equal(plan.env.MAX_THINKING_TOKENS, '0')
  assert.equal(plan.args[plan.args.indexOf('--prompt-suggestions') + 1], 'false')
  assert.equal(plan.args[plan.args.indexOf('--tools') + 1], '')
  assert.ok(plan.args.includes('--strict-mcp-config'))
  assert.equal(invocation('Claude Code', 'fixture', low).env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, undefined)
  const standard = { ...low, effort: 'medium' } as const
  assert.deepEqual(invocation('Claude Code', 'fixture', standard, false, 'plan-retry'),
    invocation('Claude Code', 'fixture', standard))
})
