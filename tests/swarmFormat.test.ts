import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { invocation, LocalTaskError } from '../server/runner.ts'
import {
  checklistSubject, checklistText, claimsCompletion, compactCheck, contributionKey, distinctWork, finalGuidance, missingChoice, missingSubject,
  orderedTeam, preservesCheck, requestedChecks, requiresHandoff, submittedChecklist, swarmFormat, wordCount,
} from '../server/swarmFormat.ts'
import { crew } from '../src/data/crew.ts'
import { localModel, managerModel } from '../src/types/atlas.ts'

const task = 'Prepare a checklist. Put Pixel first and the art lead must put Iris first, Luna second. ' +
  'Assign Iris the heading size check. Keep each brief under seven words. ' +
  'All specialists give just one check under eight words. Atlas gives a final checklist under 20 words.'

test('local Atlas can request no reasoning without changing other CLI settings or hosted and fixed routes', () => {
  const local = invocation('Codex', 'test', undefined, false, 'atlas')
  assert.equal(local.args[local.args.indexOf('--effort') + 1], 'none')
  assert.equal(local.args[local.args.indexOf('--reasoning-summary') + 1], 'none')
  assert.equal(local.env.CODEX_OSS_BASE_URL, 'http://127.0.0.1:11434/v1')
  assert.ok(local.args.includes('--oss') && local.args.includes('--ephemeral'))
  assert.equal(local.args[local.args.indexOf('--sandbox') + 1], 'read-only')
  for (const model of [localModel, managerModel]) {
    const route = { model, effort: 'high' } as const
    assert.deepEqual(invocation('Codex', 'test', route, false, 'atlas'), invocation('Codex', 'test', route))
  }
  assert.ok(!invocation('Codex', 'test').args.includes('--effort'))
})

test('list markers do not create false word-limit warnings at the checklist boundary', () => {
  const text = Array.from({ length: 4 }, () =>
    '- Check keyboard focus through each section before approving the next build.').join('\n')
  const { final } = swarmFormat('Atlas gives a final checklist under 45 words.')
  assert.equal(wordCount(text), 44)
  assert.equal(wordCount(text), final)
  assert.equal(wordCount(text + ' Now.'), final + 1)
  assert.equal(wordCount('- 2026 3.2.1 64x dark-mode café 日本語 — ✓'), 6)
  assert.equal(wordCount('- - •'), 0)
})

test('only explicit named first-turn handoffs supersede normal work', () => {
  const request = 'On their first specialist turn Ada West must reply exactly "BLOCKED: Need advice."'
  assert.ok(requiresHandoff(request, 'Ada West'))
  assert.ok(!requiresHandoff(request, 'West'))
  assert.ok(!requiresHandoff('If access fails, ' + request, 'Ada West'))
  assert.ok(!requiresHandoff(request.replace('BLOCKED', 'READY'), 'Ada West'))
})

const loadCheck = 'Measure widget load time at 3G speed with 90th percentile under 2s.'

test('overlength checks fit by equivalent notation without rounding or clipping details', () => {
  assert.equal(wordCount(loadCheck), 12)
  assert.equal(compactCheck(loadCheck, 12), loadCheck)
  assert.equal(compactCheck(loadCheck, 11), 'Measure widget load time at 3G speed with 90th percentile <2s.')
  assert.equal(compactCheck(loadCheck, 10), 'Measure widget load time at 3G speed with p90 <2s.')
  assert.equal(compactCheck(loadCheck, 4), loadCheck)
  const equivalents = [
    ['Check packet loss no more than 0.25%.', 'Check packet loss ≤0.25%.'],
    ['Check latency below 150 ms.', 'Check latency <150ms.'],
    ['Keep storage at least 2.5MiB.', 'Keep storage ≥2.5MiB.'],
    ['Measure temperature greater than -4.5°C.', 'Measure temperature >-4.5°C.'],
    ['Ensure that contrast remains readable.', 'Ensure contrast remains readable.'],
    ['Make sure that backups run nightly.', 'Ensure backups run nightly.'],
  ]
  for (const [before, after] of equivalents) {
    assert.equal(compactCheck(before, wordCount(after)), after)
    assert.ok(preservesCheck(before, after))
  }
  for (const phrase of ['Run tests under 5G coverage.', 'Test over 3 days.', 'Keep label “under 2s”.',
    'Preserve the 99.9th percentile.', 'Inspect the model P40 number.',
    'Check that “under 2s” is displayed.', 'Check speed not under 2s.', 'Check under 10ms.\nCheck power.']) {
    assert.equal(compactCheck(phrase, wordCount(phrase) - 1), phrase)
  }
})

test('literal ratio and exclusion checks keep their operands, negation and scope', () => {
  const contrast = 'Measure text-to-background contrast at 4.5:1 ratio in normal and low light modes.'
  const logs = 'Request time API logs without including user clock ID in response headers.'
  for (const [original, expected] of [
    [contrast, 'Measure text-to-background contrast at 4.5:1 in normal and low light modes.'],
    [logs, 'Request time API logs without user clock ID in response headers.'],
    ['Set image dimensions to 16:9 ratio.', 'Set image dimensions to 16:9.'],
    ['Export audits without including private addresses.', 'Export audits without private addresses.'],
  ]) {
    const limit = wordCount(original) - 1
    assert.equal(compactCheck(original, limit), expected)
    assert.equal(wordCount(expected), limit)
    assert.ok(preservesCheck(original, expected))
    assert.equal(compactCheck(original, limit + 1), original)
    assert.equal(compactCheck(original, limit - 1), original)
  }
  assert.equal(wordCount(contrast), 12)
  assert.equal(wordCount(logs), 12)
  assert.ok(!preservesCheck(contrast, 'Measure contrast at 4:1.'))
  assert.ok(!preservesCheck(logs, 'Request time API logs including user clock ID in response headers.'))
  for (const phrase of ['Check the ratio in low light.', 'Check at 2:1 ratio tolerance.',
    'Check at 2:1:3 ratio.', 'Check at a 3:1 ratio.', 'Show “at 4:1 ratio” in settings.',
    'Export without including or deleting IDs.', 'Test without including only numbers.',
    'Verify the phrase “without including names”.', 'Keep totals including taxes.']) {
    assert.equal(compactCheck(phrase, wordCount(phrase) - 1), phrase)
  }
})

test('a shorter answer must keep measurements in order and preserve strict bounds', () => {
  const concise = 'Check widget latency at 3G, 90th percentile <2s.'
  assert.ok(preservesCheck(loadCheck, concise))
  assert.ok(preservesCheck(loadCheck, 'Check 3G widget load p90 <2s.'))
  for (const altered of ['3G|5G', '3G|', '90th|95th', 'percentile|', '<2s|2s', '<2s|≤2s', '<2s|>2s',
    '<2s|<2ms', '<2s|<20s', '<2s|<2s and >1s']) {
    const [from, to] = altered.split('|')
    assert.ok(!preservesCheck(loadCheck, concise.replace(from, to)), altered)
  }
  assert.ok(!preservesCheck('Test at 2 MB.', 'Test at 2 Mb.'))
  assert.ok(!preservesCheck('Keep loss below 2%.', 'Keep loss below 2.'))
  assert.ok(!preservesCheck('Never exceed 5 seconds.', 'Exceed 5 seconds.'))
  assert.ok(!preservesCheck('Load in at most 2s.', 'Load in under 2s.'))
  assert.ok(preservesCheck('Load in at most 2s.', 'Load in <= 2 s.'))
})

test('a fitting numeric edit saves a call and an impossible edit withholds the check without granting credit', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  for (const mode of ['fit', 'rewrite', 'wrong bound', 'lost choice', 'missing number', 'failure']) {
    let calls = 0, edits = 0
    const ready = mode === 'lost choice'
    const original = ready ? 'Check the selected navy label at a width of 440px.' : loadCheck
    const desk = new Dispatch(undefined, async (_tool, input) => {
      if (input.includes('Available people: ')) {
        const options = input.split('Available people: ')[1].split('\n')[0]
        return JSON.stringify({ assignments: crew.filter(a => options.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: 'Check widget timing.' })) })
      }
      if (input.startsWith('You are Lyra,')) return 'READY: I approve navy.'
      if (input.startsWith('You are Atlas,')) return ready ? 'Inspect the navy label for readability.' : 'Look for overlapping text.'
      if (!input.startsWith('You are Cosmo,')) return 'Check layout ' + input.split(',')[0].slice(8) + '.'
      if (input.includes('Compress your own submission') || input.includes('Your edit lost a constraint')) {
        edits++
        assert.doesNotMatch(input, /Task data:/)
        if (mode === 'failure') throw new LocalTaskError('private interruption')
        if (mode === 'wrong bound') return 'Check 3G widget 90th percentile ≤2s.'
        if (mode === 'lost choice') return 'Check green label at 440px.'
        if (mode === 'missing number') return 'Check widget latency under 2s.'
        return 'Check 3G widget 90th percentile <2s.'
      }
      if (ready && !calls++) return 'BLOCKED: Which color?'
      return original
    })
    const max = mode === 'fit' ? 11 : 7
    const mission = await desk.start('Specialists give one check at most ' + max + ' words. Final checklist.',
      [], true, undefined, true, undefined, false, true)
    assert.equal(mission.status, mode === 'fit' || mode === 'rewrite' ? 'done' : 'blocked')
    assert.equal(edits, mode === 'fit' ? 0 : mode === 'failure' || mode === 'rewrite' ? 1 : 2)
    const value = mission.events.find(e => e.kind === 'work' && e.by === 'office:cosmo')?.text
    const issues = mission.events.filter(e => e.kind === 'issue' && e.by === 'office:cosmo')
    if (mode === 'fit' || mode === 'rewrite') {
      assert.equal(issues.length, 0)
      assert.ok(value && wordCount(value) <= max)
      assert.ok(preservesCheck(original, value))
    } else {
      assert.equal(value, undefined)
      assert.equal(issues.length, 1)
      assert.match(issues[0].text, /7-word limit/)
    }
    if (ready) assert.equal(mission.events.filter(e => e.kind === 'chat').length, 2)
    assert.doesNotMatch(JSON.stringify(mission), /private interruption/)
  }
})

test('format requests are role-specific and preserve exact assignment scope', () => {
  assert.deepEqual(swarmFormat(task), { brief: 6, worker: 7, final: 19, checklist: true })
  assert.deepEqual(swarmFormat('Write a novel under 80 words.'), { brief: 0, worker: 0, final: 0, checklist: false })
  assert.equal(swarmFormat('Workers use at most 19 words.').worker, 19)
  const team = [{ name: 'Ada' }, { name: 'Ada West' }]
  assert.deepEqual([...requestedChecks('Assign Ada West the navigation label check.', team)], [['Ada West', 'navigation label']])
  assert.equal(requestedChecks('Never assign Ada the size check.', team).size, 0)
  assert.equal(requestedChecks(task, team).size, 0)
  const art = crew.filter(a => a.parentAgentId === 'office:pixel')
  assert.deepEqual(orderedTeam(task, art).slice(0, 2).map(a => a.name), ['Iris', 'Luna'])
  assert.equal(checklistText('1. Check sizes.\n2. Check layout.'), '- Check sizes.\n- Check layout.')
  const choices = [{ scope: 'Check row height', answer: 'Use 70px.' }]
  assert.ok(missingChoice('Check row height.', choices))
  assert.ok(!missingChoice('Confirm 70px row height.', choices))
  assert.ok(missingChoice('Use bold 18pt.', [{ scope: 'Check size.', answer: 'Use bold 24pt.' }]))
  assert.deepEqual(swarmFormat('Workers under 8 words, final checklist under 20 words.'),
    { worker: 7, final: 19, checklist: true, brief: 0 })
  assert.ok(swarmFormat('Give a final checklist of no more than 20 words.').checklist)
  assert.ok(!swarmFormat('Review a final checklist and write prose.').checklist)
  assert.ok(!swarmFormat('Do not return a final checklist.').checklist)
  assert.equal(checklistText('- - Confirm size.\n* • Check labels.'), '- Confirm size.\n- Check labels.')
  assert.equal(checklistText('-\n- [ ]'), '')
  assert.equal(checklistText('Confirm 24. Review style.'), '- Confirm 24.\n- Review style.')
  assert.equal(checklistText('1. Confirm 24. 2. Review style.'), '- Confirm 24.\n- Review style.')
  assert.equal(checklistText('- Compare labels - Inspect focus - Check size'), '- Compare labels\n- Inspect focus\n- Check size')
  assert.equal(missingChoice('Check green labels.', [{ scope: 'Choose a label', answer: 'I approve green.' }]), false)
  assert.ok(distinctWork('Assign each a different short check.'))
  assert.ok(!distinctWork('Each specialist gives one check.'))
  assert.match(finalGuidance('Final checklist under 45 words.', []), /4 bullets of up to 6 words/)
})

test('short synthesis pairs the actual decision with the subject without hardcoding a product', () => {
  const task = 'Put safety first. Give a final checklist of three items under 28 words.'
  const guide = finalGuidance(task, [{ scope: 'print', topic: 'ticket', answer: 'I approve amber.' }], ['boarding', 'pass'])
  assert.match(guide, /"boarding pass"/)
  assert.match(guide, /\["ticket","amber"\]/)
  assert.match(guide, /3 bullets .*Maximum 27 words TOTAL/)
  assert.doesNotMatch(guide, /button|navy|clock|widget|first check|single view|text readability/i)
  assert.doesNotMatch(finalGuidance('Inspect the dashboard across two screens. Final checklist.', []), /single view/)
  const single = finalGuidance('Review a fare widget. Final checklist under 45 words.', [], ['fare', 'widget'])
  assert.match(single, /single view/)
  assert.match(single, /visible output directly/)
  assert.match(single, /self-contained observations/)
  assert.doesNotMatch(single, /expected value|standards|reference image/)
  assert.match(finalGuidance('Final checklist of one item under 46 words.', []), /1 bullet of up to 34 words/)
  assert.match(finalGuidance('Final checklist of 2 items under 70 words.', []), /2 bullets of up to 26 words/)
  assert.match(finalGuidance('Final checklist of 1 item under 5 words.', []), /1 bullet\. Maximum 4 words TOTAL/)
})

test('a submitted checklist requires matched choice details and complete lines within budget', () => {
  const work = [{ worker: 'Ada', text: 'Verify heading size.' }, { worker: 'Jay', text: 'Confirm contrast.' }]
  const scope = 'Decide 24pt or 18pt.'
  for (const answer of ['Use 24pt.', 'Use 24pt bold green text.', 'I approve.'])
    assert.equal(submittedChecklist('Final checklist.', 20, work, [{ worker: 'Ada', scope, answer }]), undefined)
  work[0].text = 'Verify 24pt headings.'
  assert.equal(submittedChecklist('Final checklist.', 20, work, [{ worker: 'Ada', scope, answer: 'I approve 24pt.' }]),
    '- Verify 24pt headings.\n- Confirm contrast.')
})

test('prospective checks avoid completion claims and preserve topic terms shared with the public title', () => {
  for (const line of ['- API and page verified.', '- Test passed.', 'All checks passed.',
    'Backups confirmed.', 'Test suite passed.', 'All tests failed.', 'Tests were run successfully.', 'Deployment complete.',
    'Check contrast, tests passed.', 'All tests pass.', 'Contrast meets standards.', '- [x] Check color.', 'We tested the backup.'])
    assert.ok(claimsCompletion(line), line)
  for (const line of ['Check if tests passed.', 'No changes were verified.', 'Inspect verified badges.',
    '- [ ] Compare label sizes.', 'Ensure spacing meets standards.'])
    assert.ok(!claimsCompletion(line), line)
  const topic = checklistSubject('Prepare a checklist for the new payment form. Ask about backup.', 'Payment form preview')
  assert.deepEqual(topic, ['payment', 'form'])
  assert.ok(missingSubject('Confirm button contrast.', topic))
  assert.ok(!missingSubject('Verify payment form contrast.', topic))
  assert.deepEqual(checklistSubject('Prepare a checklist for token: hidden.', 'Hidden'), [])
  assert.deepEqual(checklistSubject('Prepare checks for a small office clock widget.', 'Release rehearsal'), ['clock', 'widget'])
  assert.deepEqual(checklistSubject('Prepare checks for the payment form.', ''), ['payment', 'form'])
  assert.deepEqual(checklistSubject('Prepare checks for a page without a booking form.', 'Release'), [])
  assert.deepEqual(checklistSubject('Prepare checks for token: hidden form.', 'Release'), [])
  assert.deepEqual(checklistSubject('Prepare a checklist. Inspect backup.', 'Backup'), [])
  const work = ['Label colors verified.', 'Check navigation.', 'Inspect receipt.', 'Verify payment form contrast.']
    .map((text, i) => ({ text, worker: String(i) }))
  assert.equal(submittedChecklist('Final checklist.', 20, work, [], topic),
    '- Verify payment form contrast.\n- Check navigation.')
  assert.equal(submittedChecklist('Final checklist.', 20, work.slice(0, 3), [], topic), undefined)
})

test('automatic local plan retries use tool-free OpenCode with reasoning disabled', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9.7B' } },
    { name: 'gemma4:latest', details: { parameter_size: '7.5B' } },
  ] }))
  let retries = 0
  const desk = new Dispatch(undefined, async (tool, input, _signal, route, _report, quick, turn) => {
    if (input.includes('Available people: ')) {
      if (input.startsWith('You are Forge,') && quick) return 'Invalid plan'
      if (turn === 'plan-retry') {
        retries++
        assert.deepEqual(route, { model: localModel, effort: 'low' })
        assert.equal(tool, 'OpenCode')
        const template = JSON.parse(input.split('\n').at(-1)!)
        assert.deepEqual(template.assignments, crew.filter(a => a.parentAgentId === 'office:forge')
          .map(a => ({ name: a.name, brief: '' })))
        const { env } = invocation(tool, 'fixture', route, quick, turn)
        const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT!)
        assert.equal(config.provider.office.options.extraBody.reasoning_effort, 'none')
        assert.deepEqual(config.enabled_providers, ['office'])
        assert.deepEqual(config.permission, { '*': 'deny' })
      }
      const options = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ assignments: crew.filter(a => options.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: 'Check labels.' })) })
    }
    return 'Inspect contrast.'
  })
  const mission = await desk.start('Review labels.', [], true, undefined, true, undefined, false, true)
  assert.equal(mission.status, 'done')
  assert.equal(retries, 1)
})

test('proposed checks get one real revision for echoed briefs, unsupported claims and missed subjects', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  for (const mode of ['subject', 'correct', 'persistent']) {
    let iris = 0, luna = 0, drafts = 0, index = 0
    const desk = new Dispatch(undefined, async (_tool, input) => {
      if (input.includes('Available people: ')) {
        const options = input.split('Available people: ')[1].split('\n')[0]
        return JSON.stringify({ title: 'Payment form review', assignments: crew.filter(a => options.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: 'Check labels.' })) })
      }
      if (input.startsWith('You are Iris,')) return iris++ ? 'Check labels at maximum zoom.' : 'CHECK labels!'
      if (input.startsWith('You are Luna,')) return luna++ && mode !== 'persistent'
        ? 'Compare text contrast.' : 'Contrast verified.'
      if (input.startsWith('You are Atlas,')) {
        if (drafts++ && mode !== 'persistent') return '- Inspect payment form field sizes.\n- Check focus contrast.'
        return mode === 'subject' ? 'Check field sizes.' : 'Payment form tested. Label checks passed.'
      }
      return 'Inspect label ' + (++index) + '.'
    })
    const mission = await desk.start('Prepare checks for the new payment form. Assign each a different check. Final checklist under 32 words.',
      [], true, undefined, true, undefined, false, true)
    assert.equal(iris, 2)
    assert.equal(luna, 2)
    assert.equal(drafts, 2)
    assert.equal(mission.status, mode === 'persistent' ? 'blocked' : 'done')
    const result = mission.events.find(e => e.kind === 'result')!.text
    assert.doesNotMatch(result, /Contrast verified|Payment form tested|checks passed/i)
    if (mode === 'persistent') {
      assert.ok(mission.events.some(e => e.kind === 'issue' && e.text.includes('withheld')))
      assert.ok(!mission.events.some(e => e.kind === 'work' && e.by === 'office:luna'))
    } else assert.match(result, /^- Inspect payment form field sizes\./)
  }
})

test('concurrent duplicates trigger one genuine recheck and a double checklist miss uses complete credited checks', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  let workers = 0, corrections = 0, reviews = 0, questions = 0
  const desk = new Dispatch(undefined, async (_tool, input) => {
    const name = input.split(',')[0].slice('You are '.length)
    if (input.includes('Available people: ')) {
      const options = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ assignments: crew.filter(a => options.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: 'Check label spacing.' })) })
    }
    if (name === 'Atlas') {
      reviews++
      return 'Review spacing and contrast.'
    }
    if (name === 'Forge') return 'READY: I approve 24pt.'
    if (name === 'Flux') return questions++ ? 'Use 24pt for headings.' : 'BLOCKED: Need the size.'
    if (input.includes('Another specialist already provided')) {
      corrections++
      return 'Inspect spacing at high zoom.'
    }
    if (name === 'Nova') return 'Check focus visibility.'
    if (name === 'Byte') return 'CHECK focus visibility!'
    return 'Review paragraph ' + (++workers) + '.'
  })
  const mission = await desk.start('Review heading sizes. Assign each a different short check. Final checklist under 34 words.',
    [], true, undefined, true, undefined, false, true)
  assert.equal(mission.status, 'done')
  assert.equal(corrections, 1)
  assert.equal(reviews, 2)
  assert.equal(questions, 2)
  const work = mission.events.filter(e => e.kind === 'work').map(e => e.text)
  assert.equal(new Set(work.map(contributionKey)).size, 18)
  const summary = mission.events.find(e => e.kind === 'result')!.text.split('\n\nRecorded')[0]
  assert.match(summary, /^- Use 24pt for headings\./)
  assert.ok(summary.split('\n').every(item => work.includes(item.slice(2))))
  assert.ok(wordCount(summary) < 34)
  assert.ok(mission.events.some(e => e.kind === 'issue' && e.text.startsWith('Checklist assembled')))
})

test('Atlas can shorten one remaining assignment without re-planning the team or inventing an answer', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  for (const replacement of ['Check shortcut focus after restoration.', 'Review labels.', '']) {
    let shortened = 0
    const desk = new Dispatch(undefined, async (_tool, input, _signal, _allocation, _phase, _quick, turn) => {
      if (input.includes('Available people: ')) {
        const options = input.split('Available people: ')[1].split('\n')[0]
        return JSON.stringify({ assignments: crew.filter(a => options.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: a.name === 'Fern' ? 'Validate shortcut focus after restoring individual panels.' : 'Review labels.' })) })
      }
      if (input.includes('Preserve each assignment as a concise verb phrase')) {
        assert.equal(turn, 'atlas')
        assert.doesNotMatch(input, /Task data:/)
        shortened++
        if (shortened === 2) assert.match(input, /"qualifiers":"after"/)
        return JSON.stringify({ assignments: [{ name: 'Fern', brief: replacement }] })
      }
      return 'Inspect label widths.'
    })
    const mission = await desk.start('Keep each brief under six words.', [], true, undefined, true, undefined, false, true)
    const valid = replacement === 'Check shortcut focus after restoration.'
    assert.equal(shortened, valid ? 1 : 2)
    assert.equal(mission.events.filter(e => e.kind === 'assign').length, valid ? 24 : 0)
    const fern = mission.events.find(e => e.kind === 'assign' && e.to === 'office:fern')
    assert.equal(mission.status, valid ? 'done' : 'failed')
    assert.equal(fern?.text, valid ? replacement : undefined)
    assert.equal(mission.events.some(e => e.kind === 'issue'), !valid)
  }
})

test('Atlas revises multiple long assignments in one reply by name and preserves other roles', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  let repairs = 0
  const desk = new Dispatch(undefined, async (_tool, input) => {
    if (input.includes('Available people: ')) {
      const options = input.split('Available people: ')[1].split('\n')[0]
      return JSON.stringify({ assignments: crew.filter(a => options.includes(a.name + ' ('))
        .map(a => ({ name: a.name, brief: ['Fern', 'Pixel'].includes(a.name)
          ? 'Validate shortcut focus after restoring individual panels.' : 'Review labels.' })) })
    }
    if (input.includes('Preserve each assignment as a concise verb phrase')) {
      repairs++
      return JSON.stringify({ assignments: [
        { name: 'Pixel', brief: 'Review focus after panel restoration.' }, { name: 'Forge', brief: 'Unrequested edit.' },
        { name: 'Fern', brief: 'Check shortcut focus after restoration.' },
      ] })
    }
    return 'Inspect label widths.'
  })
  const mission = await desk.start('Keep each brief under six words.', [], true, undefined, true, undefined, false, true)
  assert.equal(repairs, 1)
  const assignments = mission.events.filter(e => e.kind === 'assign')
  assert.equal(assignments.length, 24)
  assert.equal(assignments.find(e => e.to === 'office:fern')?.text, 'Check shortcut focus after restoration.')
  assert.equal(assignments.find(e => e.to === 'office:pixel')?.text, 'Review focus after panel restoration.')
  assert.equal(assignments.find(e => e.to === 'office:forge')?.text, 'Review labels.')
  assert.ok(!mission.events.some(e => e.kind === 'issue'))
})

test('invalid assignments cannot dispatch after failed repairs, and cancellation still propagates', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9.7B' } },
  ] }))
  for (const mode of ['failure', 'invalid', 'empty', 'cancel']) {
    let plans = 0, work = 0, summaries = 0
    const desk: Dispatch = new Dispatch(undefined, async (_tool, input) => {
      const name = input.split(',')[0].slice('You are '.length)
      const correction = () => {
        if (mode === 'failure') throw new LocalTaskError('private interruption')
        if (mode === 'empty') return '- [ ]'
        if (mode === 'cancel') desk.cancel(desk.missions[0].id)
        return 'prompt: private marker'
      }
      if (input.includes('Available people: ')) {
        const options = input.split('Available people: ')[1].split('\n')[0]
        if (name === 'Pixel' && plans++) return correction()
        return JSON.stringify({ assignments: crew.filter(a => options.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: a.name === 'Iris' ? 'Check every navigation link on every page.' : 'Check alignment.' })) })
      }
      if (name === 'Iris') return work++ ? correction() : 'Check all links across the navigation bar.'
      if (name === 'Atlas') return summaries++ ? correction() : 'Verify every link in the navigation bar.'
      return 'Check alignment.'
    })
    const mission = await desk.start('Review navigation. Keep briefs under five words. Workers under five words, final checklist under six words.',
      [], true, undefined, true, undefined, false, true)
    if (mode === 'cancel') {
      assert.equal(mission.status, 'cancelled')
      assert.equal(summaries, 0)
      continue
    }
    assert.equal(mission.status, 'failed')
    assert.equal(mission.events.filter(e => e.kind === 'issue').length, 1)
    assert.ok(!mission.events.some(e => e.to === 'office:iris' || e.kind === 'work' || e.kind === 'result'))
    assert.equal(summaries, 0)
    assert.doesNotMatch(JSON.stringify(mission), /private marker|private interruption|redacted/)
  }
})

test('the responsible models revise inaccurate briefs, long work and omitted confirmed details', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel, details: { parameter_size: '9.7B' } },
    { name: 'gemma4:latest', details: { parameter_size: '7.5B' } },
  ] }))
  let plans = 0, iris = 0, revisions = 0, summaries = 0
  const desk = new Dispatch(undefined, async (tool, input, _signal, _route, _report, _quick, turn) => {
    const name = input.split(',')[0].slice('You are '.length)
    if (tool === 'Codex') assert.equal(turn, 'atlas')
    if (input.includes('Available people: ')) {
      const roster = input.split('Available people: ')[1].split('\n')[0]
      const assignments = crew.filter(a => roster.includes(a.name + ' (')).reverse()
        .map(a => ({ name: a.name, brief: 'Check the label.' }))
      if (name === 'Pixel') {
        assert.ok(input.includes('Required assignment for Iris'))
        if (plans++) {
          assert.match(input, /Failed briefs \(data\)/)
          assignments.find(a => a.name === 'Iris')!.brief = 'Check heading size.'
          assignments.find(a => a.name === 'Luna')!.brief = 'Verify each heading label against accessibility requirements for all devices.'
        }
      }
      return JSON.stringify({ title: 'Check labels', assignments })
    }
    if (name === 'Iris') {
      if (++iris === 1) return 'Inspect size.'
      if (iris === 2) return 'BLOCKED: What size?'
      return 'Confirm 24pt heading size.'
    }
    if (name === 'Pixel') return 'READY: Use 24pt.'
    if (name === 'Luna') return revisions++ ? 'Check focus contrast.' : 'Confirm all labels have sufficient contrast in focus states.'
    if (name === 'Atlas') {
      assert.ok(input.includes('Use 24pt.'))
      return summaries++ ? 'Verify 24pt headings. Compare contrast while focused.' : 'Verify headings and focus contrast.'
    }
    return 'Check label ' + name + '.'
  })
  const m = await desk.start(task + ' On her first turn Iris must reply exactly "BLOCKED: What size?"',
    [], true, undefined, true, undefined, false, true)
  assert.equal(m.status, 'done')
  assert.equal(plans, 2)
  assert.equal(iris, 3)
  assert.equal(revisions, 2)
  assert.equal(summaries, 2)
  const jobs = m.events.filter(e => e.kind === 'assign')
  assert.equal(jobs.length, 24)
  assert.equal(jobs[0].to, 'office:pixel')
  assert.equal(jobs[6].to, 'office:iris')
  assert.equal(jobs[6].text, 'Check heading size.')
  assert.equal(jobs.find(j => j.to === 'office:luna')!.text, 'Check the label.')
  assert.ok(!m.events.some(e => e.kind === 'issue'))
  const submissions = m.events.filter(e => e.kind === 'work')
  assert.equal(submissions.length, 18)
  assert.ok(submissions.every(e => wordCount(e.text) <= 7))
  assert.equal(m.events.filter(e => e.kind === 'chat').length, 2)
  const result = m.events.find(e => e.kind === 'result')!.text.split('\n\nRecorded')[0]
  assert.equal(result, '- Verify 24pt headings.\n- Compare contrast while focused.')
})
