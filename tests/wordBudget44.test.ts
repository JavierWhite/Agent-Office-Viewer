import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compactCheck, preservesCheck, wordCount } from '../server/swarmFormat.ts'

const ruby = 'Verify clock sync timing integrity against local system time within 10ms after render.'
const orion = 'Forge authorizes navy color, verify clock render stays crisp within 60fps threshold immediately after approval.'

test('timed and approval-dependent checks retain their action, reference, decision and bound', () => {
  for (const [source, expected] of [
    [ruby, 'Verify clock sync against local system time within 10ms after render.'],
    [orion, 'Upon Forge’s navy color approval, verify crisp clock render within 60fps.'],
    ['Measure sensor drift accuracy against lab reference within 5.5ms before calibration.',
      'Measure sensor drift against lab reference within 5.5ms before calibration.'],
    ['Ada approves amber, inspect warning banner immediately after approval.',
      'Upon Ada’s amber approval, inspect warning banner.'],
  ]) {
    const limit = wordCount(expected)
    assert.ok(limit <= 11)
    assert.equal(compactCheck(source, limit), expected)
    assert.ok(preservesCheck(source, expected))
    assert.equal(compactCheck(source, limit - 1), source)
    assert.equal(compactCheck(source, wordCount(source)), source)
  }
})

test('ambiguous approvals, fixed wording and non-temporal objects keep the original check', () => {
  for (const text of [
    'Ada approves amber or red, inspect warning banner immediately after approval.',
    'Ada denies amber, inspect warning banner immediately after approval.',
    'Ada approves amber, inspect warning banner before approval.',
    'Verify backup integrity against local checksums within 10ms after render.',
    'Verify payment timing integrity against local system time within 10ms after render.',
    'Check "signal stays clear" within 12ms threshold.',
    'Check latency within 12ms threshold tolerance.',
  ]) assert.equal(compactCheck(text, wordCount(text) - 1), text)
})

test('a shorter model rewrite cannot move the check or reverse a strict bound', () => {
  assert.ok(!preservesCheck(ruby, ruby.replace('after', 'before')))
  assert.ok(!preservesCheck(orion, orion.replace('immediately ', '')))
  assert.ok(!preservesCheck(orion, orion.replace('60fps', '60Hz')))
  assert.ok(!preservesCheck(ruby, ruby.replace('within 10ms', '<10ms')))
})

test('matching the numbers alone cannot replace the requested object, action or approval', () => {
  const approved = compactCheck(orion, 11)
  assert.ok(!preservesCheck(orion, orion.replace('navy', 'lime')))
  assert.ok(!preservesCheck(orion, approved.replace('Forge', 'Ada')))
  assert.ok(!preservesCheck(orion, approved.replace('navy', 'amber')))
  assert.ok(!preservesCheck(ruby, 'Within 10ms after render.'))
  assert.ok(!preservesCheck(ruby, 'Check backups within 10ms after render.'))
  assert.ok(!preservesCheck(ruby, 'Delete clock logs within 10ms after render.'))
  assert.ok(preservesCheck(ruby, 'Compare clock to local time within 10ms after render.'))
  assert.ok(preservesCheck(orion, approved.replace('verify', 'inspect')))
  assert.equal(compactCheck('Verify the display stays readable during startup.', 6),
    'Verify the readable display during startup.')
})
