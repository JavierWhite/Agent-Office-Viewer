import assert from 'node:assert/strict'
import { test } from 'node:test'
import { acceptsWorkerDecision, hasDecisionDenial } from '../scripts/qa/decision.ts'

test('an already approved decision needs no additional wait', () => {
  for (const text of [
    'Confirm navy button renders as lead approved.',
    'Validate navy as the approved button color.',
    'Render navy button to confirm final state.',
    'Verify button displays navy without awaiting further approval.',
    'Confirm navy button color per lead approval.',
    'Verify navy button color on all themes.',
    'Verify the button is navy WITHOUT waiting for additional approval.',
  ]) {
    assert.equal(hasDecisionDenial(text), false, text)
    assert.equal(acceptsWorkerDecision(text, 'button', 'navy'), true, text)
  }
  assert.ok(acceptsWorkerDecision('Review the amber ticket without awaiting additional approval.', 'ticket', 'amber'))
  assert.ok(acceptsWorkerDecision('Inspect the exit sign in dark green.', 'exit sign', 'dark green'))
})

test('a denial, unresolved status or bypass still fails even beside an exempt phrase', () => {
  for (const status of [
    'not approved', 'never approved', 'no approval', 'unconfirmed', 'pending approval', 'unapproved',
    'denied', 'rejected', 'approval missing', 'blocked', 'awaiting approval', 'awaiting further approval',
    'without approval', 'without explicit approval', 'without awaiting approval', 'without waiting for approval',
    'cannot proceed', "can't proceed", 'can’t proceed', 'without needing approval',
    'approval required', 'requires further approval', 'if approved', 'approval revoked',
    'without awaiting further approval but still pending',
    'without awaiting further approval. Approval was denied.',
  ]) {
    const text = 'Verify navy button ' + status + '.'
    assert.equal(hasDecisionDenial(text), true, text)
    assert.equal(acceptsWorkerDecision(text, 'button', 'navy'), false, text)
  }
  assert.ok(hasDecisionDenial('Do not use navy without awaiting further approval.'))
})

test('a positive decision must apply to the named item in the same check', () => {
  for (const text of [
    'Confirm navy header. Inspect button contrast.',
    'Verify the navy header beside the button.',
    'Replace the navy button with red.', 'Use the navy button if Forge approves.',
    'Avoid the navy button.', 'Set button to navy, then change it to red.',
    'Approval for the navy button is still outstanding.',
    'Check button contrast and navy label.',
    'Verify the red button with navy text.', 'Verify the red button on navy background.',
    'Inspect button using navy border.', 'Check button displays navy text.',
    'Check button color.\nDisplay navy.',
    'Verify green button while header displays navy.',
    'Inspect navy icon on the button without awaiting further approval.',
    'Check navybutton.', 'Verify button displays navyish.', 'Check navy only.',
    'READY: Use navy button.', 'Check navy button?', '[redacted]',
  ]) assert.equal(acceptsWorkerDecision(text, 'button', 'navy'), false, text)
  assert.ok(!acceptsWorkerDecision('Test navy button.', '', 'navy'))
  assert.ok(!acceptsWorkerDecision('Test navy button.', 'button', '.*'))
})
