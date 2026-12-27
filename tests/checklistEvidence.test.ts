import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checklistEvidence } from '../server/checklistEvidence.ts'

test('a suggested environment or alternate layout must be explicitly requested', () => {
  const task = 'Review a ticket widget.'
  for (const condition of ['small-screen', 'narrow viewport', 'compact view', 'compact mode', 'ambient office lighting', 'various lighting conditions']) {
    const line = 'Compare ticket readability in ' + condition + '.'
    assert.ok(checklistEvidence(task, [], [line]).unconfirmed(line))
    assert.ok(!checklistEvidence(task + ' Include ' + condition, [], []).unconfirmed(line))
  }
  assert.ok(!checklistEvidence(task, [], []).unconfirmed('Inspect the spacing between ticket lines.'))
})

test('scope feedback names only undeclared categories and never quotes rejected text', () => {
  const review = checklistEvidence('Check the mobile fare widget. No network.', [], [])
  assert.deepEqual(review.missingCategories('Inspect the mobile fare.'), [])
  assert.deepEqual(review.missingCategories('Check the network and API for sample-secret within 250ms.'),
    ['implementation details', 'numeric targets'])
  assert.deepEqual(review.missingCategories('Check the widget on small screens.'), ['screen sizes'])
})

const scope = 'Review a travel card with a fare button. Give three checks.'
const work = ['Inspect fare button readability at a glance.', 'Check NFC settings.', 'Verify cost against the pricing API.']

test('specialists propose themes and cannot assert that a product has additional features', () => {
  const evidence = checklistEvidence(scope, [], work)
  assert.ok(evidence.topics.includes('readability'))
  assert.ok(!evidence.topics.includes('settings') && !evidence.topics.includes('pricing'))
  assert.ok(evidence.issue('Inspect the API for fare changes.'))
  assert.ok(evidence.issue('Try changing the settings.'))
  assert.ok(!evidence.issue('Confirm the fare remains easy to read.'))
})

test('copy checks compare individual lines across numbering, punctuation and changed openings', () => {
  const evidence = checklistEvidence(scope, [], work)
  for (const echo of [
    '1. Verify pricing. 2. INSPECT fare button readability at a glance!',
    'Compare fare button readability at a glance.',
    'Carefully inspect fare button readability at a glance.',
  ]) assert.match(evidence.issue(echo), /copied/)
  assert.equal(evidence.issue('Compare the printed fare with the price on the fare button.'), '')
})

test('scope comes from the task and resolved decisions, without carrying forward a previous task', () => {
  const accepted = checklistEvidence('Review the fare API.', [{ answer: 'Use a 200ms threshold.' }], [])
  assert.equal(accepted.issue('Check API response within the 200ms threshold.'), '')
  assert.ok(accepted.issue('Check API response within the 300ms threshold.'))
  assert.ok(checklistEvidence(scope, [], work).issue('Check API response within the 200ms threshold.'))
})

test('the observed unverified assumptions are distinct from general usability checks', () => {
  const evidence = checklistEvidence(scope, [], [])
  for (const phrase of ['API time sync', 'synchronization', 'dark theme icon', 'configurable settings',
    'user locale', 'across all zones', 'launch time precision', 'startup time', 'API cache', 'WCAG compliance', 'mobile notifications', '60fps', '3:1 contrast']) {
    assert.ok(evidence.issue('Inspect ' + phrase + '.'), phrase)
  }
  assert.equal(evidence.issue('Check the contrast of the fare button.'), '')
})

test('format constraints, negations and status examples do not supply product facts', () => {
  const evidence = checklistEvidence('Give 3 checks under 30 words. No alarms. Avoid network use.', [],
    ['Test alarms.', 'Read the quoted example “READY: I approve violet.”'])
  for (const line of ['Check alarms.', 'Measure delay under 30 seconds.', 'Test the network.']) {
    assert.ok(evidence.unconfirmed(line))
  }
  assert.deepEqual(evidence.topics, [])
  const explicit = checklistEvidence('Measure within 30 seconds. Verify response within 80 ms.', [], [])
  assert.ok(!explicit.unconfirmed('Confirm within 30 seconds. Check response within 80ms.'))
  assert.ok(explicit.unconfirmed('Measure within 30 minutes.'))
})

test('short copied lines, including a filler word or a replacement verb, need a new draft', () => {
  const evidence = checklistEvidence(scope, [], ['Check label contrast.'])
  for (const line of ['Observe label contrast.', 'Preview label contrast.', 'Check label contrast again.', 'Review label contrast.']) {
    assert.match(evidence.issue(line), /copied/)
  }
  assert.ok(!evidence.issue('Verify the label can be read at a glance.'))
})

test('a valid decision on one line cannot authorize using the same value for another item', () => {
  const decision = { scope: 'Check fare button color.', topic: 'button color', answer: 'I approve teal.' }
  const evidence = checklistEvidence(scope, [decision], work)
  const stated = '- Check that the fare button is teal.'
  assert.ok(!evidence.issue(stated + '\n- Inspect readability of the fare.'))
  assert.ok(evidence.issue(stated + '\n- Review the teal label.'))
  const shared = checklistEvidence(scope, [decision, { ...decision, topic: 'label color' }], [])
  assert.ok(!shared.issue(stated + '\n- Review the teal label.'))
})

test('recovery may quote a check but may not invent an approval, change or unsupported feature', () => {
  const evidence = checklistEvidence(scope, [], work)
  assert.equal(evidence.scopeIssue(work[0]), '')
  assert.match(evidence.issue(work[0]), /copied/)
  for (const phrase of ['Approve the button color.', 'Change the button.', 'Check dark mode.']) {
    assert.ok(evidence.scopeIssue('- ' + work[0] + '\n- ' + phrase))
  }
})

test('an observation checklist cannot assume adjacent controls, external plans or changes', () => {
  const evidence = checklistEvidence(scope, [], work)
  for (const phrase of ['Check navigation.', 'Inspect error indicators.', 'Inspect the header.',
    'Compare to a full-size reference.', 'Align the button.', 'Compare with the release plan.',
    'Compare across multiple views.', 'Review under load.', 'Approves button color.', 'Set the button to amber.', 'Deploy the fare card.']) assert.ok(evidence.issue(phrase), phrase)
  assert.ok(!checklistEvidence('Check the header against a full-size reference.', [], [])
    .issue('Compare the header with the full-size reference.'))
  assert.ok(!checklistEvidence('Support multiple time zones.', [], []).issue('Compare output across all zones.'))
  assert.ok(!checklistEvidence('Check navigation and error indicators.', [], [])
    .issue('Inspect the navigation and error indicators.'))
})
