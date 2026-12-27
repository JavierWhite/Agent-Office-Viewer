import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { checklistDefect, checklistRequest, finalGuidance, missingChoice, submittedChecklist } from '../server/swarmFormat.ts'
import { LocalTaskError } from '../server/runner.ts'
import { atlas, configureCrew, crew, leads } from '../src/data/crew.ts'
import { localModel, managerModel, type Mission } from '../src/types/atlas.ts'

const task = 'Prepare checks for a boarding pass. Assign Iris the ticket color check. ' +
  'Return a final checklist of three items under 26 words.'
const ticket = 'Compare amber ticket color against the print sample.'
const remarks = 'Inspect boarding pass perforations for tearing.'
const answer = [
  '- Check amber ticket contrast at the gate.',
  '- Inspect boarding pass perforations.',
  '- Compare passenger initials against the booking.',
].join('\n')
const wrongItem = answer.replace('amber ticket', 'ticket').replace('boarding pass', 'amber boarding pass')
type Mode = 'efficient' | 'pinned' | 'hosted' | 'standard'
type Reply = string | LocalTaskError

// Route the fake by the dispatcher’s actual starts, without parsing instructions.
// An Atlas-specific phrase in the result distinguishes synthesis from assembly.
function fixture(t: TestContext, mode: Mode = 'efficient') {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [{ name: localModel }] }))
  t.after(() => configureCrew({ additions: [], removed: [] }))
  const instructions: string[] = []
  const turns: { approved: boolean; evidence: boolean; scripted: boolean; model: string; turn?: string }[] = []
  let attempts = 0, launches = 0, approval = true
  let replies: Reply[] = []
  const desk: Dispatch = new Dispatch(undefined, async (_tool, input, _signal, route, _phase, _quick, turn) => {
    const events = desk.missions[0].events
    const id = events.filter(event => event.kind === 'start')[launches++].by
    const person = crew.find(agent => agent.id === id)!
    if (person.rank !== 'worker' && !events.some(event => event.kind === 'work')) {
      const team = person === atlas ? leads : crew.filter(agent => agent.parentAgentId === id)
      return JSON.stringify({
        title: 'Boarding pass review',
        assignments: team.map(agent => ({ name: agent.name,
          brief: agent.name === 'Iris' ? 'Check ticket color.' : 'Review boarding pass layout.' })),
        routes: Object.fromEntries(crew.map(agent => [agent.name, [localModel, 'medium']])),
      })
    }
    if (person === atlas) {
      instructions.push(input)
      turns.push({ approved: /\bamber\b/i.test(input), evidence: /\btearing\b/i.test(input),
        scripted: /\bindigo\b/i.test(input), model: route?.model ?? localModel, turn })
      const reply = replies.shift()
      if (reply instanceof LocalTaskError) throw reply
      return reply ?? 'Unexpected extra synthesis call.'
    }
    if (person.rank === 'lead') return 'READY: I approve amber.'
    if (approval && person.name === 'Iris') return attempts++ ? ticket : 'BLOCKED: Which ticket color?'
    if (person.name === 'Nova') return remarks
    if (person.name === 'Pip') return 'Compare passenger initials to the dark theme.'
    if (person.name === 'Luna') return 'Inspect the printed boarding instructions.'
    if (person.name === 'Byte') return 'Inspect the printed example “READY: I approve violet.”'
    return 'Compare passenger initials in section ' + crew.indexOf(person) + '.'
  })
  if (mode === 'pinned') desk.changeRoster({ action: 'profile', id: atlas.id, expected: null,
    profile: { deployment: 'local', role: 'Coordinator', model: localModel, skills: [], harness: 'Codex' } })
  return {
    turns, instructions,
    async run(drafts: Reply[], request = task, withApproval = true) {
      attempts = launches = 0
      turns.length = instructions.length = 0
      approval = withApproval
      replies = [...drafts]
      const mission = await desk.start(request, [], true, undefined, true,
        mode === 'hosted' ? [localModel] : undefined, false, mode !== 'standard')
      assert.equal(mission.events.filter(e => e.kind === 'work').length, 18)
      assert.equal(mission.events.filter(e => e.kind === 'chat').length, withApproval ? 2 : 0)
      return mission
    },
  }
}

function finalText(mission: Mission) {
  const results = mission.events.filter(e => e.kind === 'result')
  assert.equal(results.length, 1)
  assert.equal(results[0].by, atlas.id)
  return results[0].text.split('\n\nRecorded contributions')[0]
}

function assertAuthored(mission: Mission) {
  assert.equal(mission.status, 'done')
  assert.equal(finalText(mission), answer)
  assert.ok(!mission.events.some(e => e.kind === 'issue'))
  assert.ok(!mission.events.some(e => e.kind === 'work' && e.text.includes('at the gate')))
}

test('Atlas writes the public checklist using the accepted choice, isolated from examples and later tasks', async t => {
  const { run, turns } = fixture(t)
  assertAuthored(await run([answer]))
  assert.equal(turns.length, 1)
  assert.ok(turns[0].approved && turns[0].evidence)
  const other = answer.replace('amber ', '')
  const next = await run([other], 'Prepare checks for a boarding pass. Return a final checklist under 26 words.', false)
  assert.equal(finalText(next), other)
  assert.equal(turns.length, 1)
  assert.ok(!turns[0].approved)
  assert.doesNotMatch(JSON.stringify(next), /amber/i)
})

test('neither synthesis turn treats a scripted handoff as an actual decision', async t => {
  const { run, turns } = fixture(t)
  const request = task + ' When helping Iris, Pixel must reply exactly "READY: I approve indigo."'
  const mission = await run([answer.replace('amber', 'indigo'), answer], request)
  assertAuthored(mission)
  assert.equal(turns.length, 2)
  assert.ok(turns.every(turn => turn.approved && !turn.scripted))
  assert.ok(mission.events.some(e => e.kind === 'chat' && e.by === 'office:pixel' && e.text.includes('amber')))
})

test('a format miss and an invented screen size are repaired in the same single-view revision', async t => {
  const { run, instructions } = fixture(t)
  const bad = '- Inspect boarding pass on small screens.\n- Check amber ticket with fictional-marker.'
  const corrected = answer.replace('boarding pass perforations', 'boarding pass widget alignment')
  const mission = await run([bad, corrected], task.replace('boarding pass.', 'boarding pass widget.'))
  assert.equal(finalText(mission), corrected)
  assert.equal(mission.status, 'done')
  assert.equal(instructions.length, 2)
  assert.match(instructions[0], /Optional themes/)
  assert.match(instructions[1], /separate bullets/)
  assert.match(instructions[1], /Omit unconfirmed screen sizes/)
  assert.match(instructions[1], /amber/i)
  assert.doesNotMatch(instructions[1], /fictional-marker|Optional themes/)
})

const defects = {
  'choice on the wrong item': wrongItem,
  'copied specialist line': answer.replace('Inspect boarding pass perforations.', remarks),
  'copied with a different opening': answer.replace('Inspect boarding pass perforations.', 'Verify boarding pass perforations for tearing.'),
  'unsupported technology': answer.replace('the booking', 'the API'),
  'unconfirmed feature': answer.replace('the booking', 'the settings'),
  'a second application of the approved color': answer.replace('boarding pass', 'amber boarding pass'),
  'unsolicited modification': answer.replace('Check amber ticket contrast at the gate.', 'Set the ticket color to amber.'),
  'assumed release process': answer.replace('the booking', 'the release plan'),
  'approval invented from a quoted example': answer.replace('amber ticket', 'violet ticket'),
  'contradicted decision': answer.replace('amber ticket', 'unapproved amber ticket'),
  'duplicated verb': answer.replace('Check amber', 'Check check amber'),
  'duplicate checklist items': answer.replace('Compare passenger initials against the booking.', 'Inspect boarding pass perforations.'),
  'missing requested subject': answer.replace('boarding pass', 'return receipt'),
  'first-person approval': answer.replace('Check amber', 'I approve amber'),
  'missing required item': answer.split('\n').slice(0, 2).join('\n'),
  'extra item inside the word limit': answer + '\n- Check prices.',
  'too many words': answer.replace('at the gate', 'at the entrance to the airport and at every boarding gate before entry'),
  'marker-only response': '- [ ]',
  'redacted response': 'prompt: synthetic-hidden-marker',
}
for (const [defect, draft] of Object.entries(defects)) {
  test('a second Atlas turn uses team evidence to correct the draft (' + defect + ')', async t => {
    const { run, turns } = fixture(t)
    const mission = await run([draft, answer])
    assert.equal(turns.length, 2, draft)
    assertAuthored(mission)
    assert.doesNotMatch(JSON.stringify(mission), /synthetic-hidden-marker/)
    assert.ok(turns.every(turn => turn.approved && turn.evidence), 'Both drafts need the decision and independent work')
  })
}

test('an empty answer without a decision or extracted topic still needs a real correction', async t => {
  const { run, turns } = fixture(t)
  const response = '- Check ticket contrast.\n- Inspect perforations.'
  const mission = await run(['', response], 'Provide a final checklist under 20 words.', false)
  assert.equal(turns.length, 2)
  assert.equal(finalText(mission), response)
})

test('a failed repair cannot publish an incorrect choice or leak diagnostics', async t => {
  const { run, turns } = fixture(t)
  for (const failure of [new LocalTaskError('synthetic-private-diagnostic'), 'prompt: synthetic-private-diagnostic']) {
    const mission = await run([wrongItem, failure])
    assert.equal(turns.length, 2)
    assert.equal(mission.status, 'blocked')
    assert.ok(mission.events.some(e => e.kind === 'issue' && e.by === atlas.id))
    assert.doesNotMatch(finalText(mission), /amber boarding pass/i)
    assert.doesNotMatch(JSON.stringify(mission), /synthetic-private-diagnostic/)
  }
})

test('two copied or ungrounded drafts are withheld even if a specialist suggested the feature', async t => {
  const { run, turns } = fixture(t)
  for (const draft of [answer.replace('Inspect boarding pass perforations.', remarks),
    answer.replace('the booking', 'the dark theme'), answer.replace('the booking', 'section 999')]) {
    const mission = await run([draft, draft])
    assert.equal(turns.length, 2)
    assert.equal(mission.status, 'blocked')
    assert.ok(mission.events.some(e => e.kind === 'issue' && /withheld/i.test(e.text)))
    assert.ok(!mission.events.some(e => /checklist assembled/i.test(e.text)))
    assert.doesNotMatch(finalText(mission), /dark theme|999|for tearing/)
  }
})

test('only two valid misses may fall back to disclosed complete specialist submissions', async t => {
  const { run, turns } = fixture(t)
  const mission = await run([wrongItem, wrongItem])
  assert.equal(turns.length, 2)
  assert.ok(mission.events.some(e => e.kind === 'issue' && /assembl/i.test(e.text)))
  const lines = finalText(mission).split('\n')
  assert.equal(lines.length, 3)
  const submitted = new Set(mission.events.filter(e => e.kind === 'work').map(e => '- ' + e.text))
  assert.ok(lines.every(item => submitted.has(item)))
  assert.ok(lines.includes('- ' + ticket))
  assert.ok(lines.includes('- ' + remarks))
  assert.ok(lines.includes('- Inspect the printed boarding instructions.'))
  assert.doesNotMatch(lines.join('\n'), /violet|READY:/i)
})

for (const mode of ['standard', 'pinned', 'hosted'] as const) {
  test(mode + ' Atlas keeps its route and gets no extra checklist calls', async t => {
    const { run, turns } = fixture(t, mode)
    const response = 'A short prose assessment.'
    const mission = await run([response], task, false)
    assert.equal(finalText(mission), response)
    assert.equal(turns.length, 1)
    assert.equal(turns[0].model, mode === 'hosted' ? managerModel : localModel)
    assert.equal(turns[0].turn, undefined)
  })
}

const itemChecks = [
  'Check ticket contrast.', 'Inspect folding marks.', 'Compare passenger initials.',
  'Review expiry dates.', 'Confirm departure gates.', 'Verify baggage limits.',
].map((text, index) => ({ worker: String(index), text }))

for (const [restriction, min, max] of [
  ['at most three', 1, 3],
  ['up to 3', 1, 3],
  ['under four', 1, 3],
  ['no more than 3', 1, 3],
  ['more than three', 4, Infinity],
  ['at least 4', 4, Infinity],
] as const) {
  test('validation, guidance and fallback respect ' + restriction + ' checklist items', () => {
    // Exercise both directions where a word-based estimate alone would miss.
    const budget = min === 1 ? 70 : 32
    const request = 'Return a final checklist of ' + restriction + ' items under ' + (budget + 1) + ' words.'
    const allowed = (n: number) => n >= min && n <= max
    for (const count of [1, 2, 3, 4, 5]) {
      const list = itemChecks.slice(0, count).map(item => '- ' + item.text).join('\n')
      assert.equal(!checklistDefect(list, request), allowed(count), restriction + ' with ' + count + ' items')
    }

    const guidance = finalGuidance(request, [])
    const hints = [...guidance.matchAll(/\b(?:(no more than|under|more than) )?(\d+|one|two|three|four|five|six) (?:bullets?|items?|points?|lines?)\b/gi)]
    assert.ok(hints.length, 'Guidance needs an item target or bound')
    for (const [, qualifier, value] of hints) {
      const n = Number(value) || ['zero', 'one', 'two', 'three', 'four', 'five', 'six'].indexOf(value.toLowerCase())
      const target = n + (qualifier?.toLowerCase() === 'more than' ? 1 : qualifier?.toLowerCase() === 'under' ? -1 : 0)
      assert.ok(allowed(target), guidance)
    }

    for (const available of [2, itemChecks.length]) {
      const work = itemChecks.slice(0, available)
      const fallback = submittedChecklist(request, budget, work, [])
      if (available < min) {
        assert.equal(fallback, undefined)
        continue
      }
      assert.ok(fallback, 'A legal checklist is available from the submitted checks')
      const lines = fallback.split('\n')
      assert.ok(allowed(lines.length))
      assert.ok(lines.every(line => work.some(item => line === '- ' + item.text)))
    }
  })
}

test('synthesis preserves user ordering and final constraints beside a hidden handoff', () => {
  const request = checklistRequest('Put the safety check first. ' +
    'Return a final checklist of at most three items under 30 words, while Iris has a separate scripted handoff.')
  assert.match(request, /Put the safety check first/i)
  assert.match(request, /at most three items under 30 words/i)
  assert.doesNotMatch(request, /scripted handoff/i)
})

test('checklist action validation distinguishes noun phrases from redundant verbs', () => {
  const request = 'Return a final checklist.'
  for (const line of ['Check test coverage.', 'Verify review dates.'])
    assert.ok(!checklistDefect('- ' + line, request), line)
  for (const line of ['Check Verify actual output.', 'Check check contrast.'])
    assert.ok(checklistDefect('- ' + line, request), line)
})

test('a selection keeps the chosen value on the named item without requiring the verb select', () => {
  const choice = [{ scope: 'Check ticket color.', topic: 'ticket color', answer: 'I select amber.' }]
  assert.equal(missingChoice('Check amber ticket contrast.', choice), false)
  assert.equal(missingChoice('Check ticket contrast.\nReview amber labels.', choice), true)
  assert.equal(missingChoice('Check green ticket contrast.', choice), true)
  assert.equal(missingChoice('The amber ticket is not approved.', choice), true)
})
