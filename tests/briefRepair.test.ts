import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compactBrief } from '../server/briefRepair.ts'
import { preservesCheck, wordCount } from '../server/swarmFormat.ts'

test('six original assignments survive a nine-word cap without replacing successful briefs', () => {
  const briefs = [
    'Inspect fare colors.',
    'Conduct a review of each route label and every station number.',
    'Assess ticket contrast.',
    'Compare the passenger count in the report with the ledger.',
    'Audit fare rounding.',
    'Check accessible directions.',
  ]
  const result = briefs.map(text => compactBrief(text, 9))
  assert.deepEqual(result, [
    briefs[0], 'Review each route label and every station number.',
    briefs[2], 'Compare passenger count in the report with the ledger.', briefs[4], briefs[5],
  ])
  assert.ok(result.every(text => wordCount(text) <= 9))
  assert.equal(new Set(result).size, 6)
})

test('retain exclusions, named parties, every condition and the full required topic', () => {
  for (const [text, topic, expected] of [
    ['Perform an audit of ticket color only if Nova approves.', 'ticket color', 'Audit ticket color only if Nova approves.'],
    ['Check the badge after the filter changes.', 'badge', 'Check badge after the filter changes.'],
    ['Please compare readings before and after the test.', 'readings', 'Compare readings before and after the test.'],
    ['Your task is to inspect The Hague departures without cancellations.', 'The Hague', 'Inspect The Hague departures without cancellations.'],
    ['Review the printing rules for the station without changing permissions.', 'printing rules', 'Review printing rules for station without changing permissions.'],
  ]) {
    const limit = wordCount(expected)
    assert.equal(compactBrief(text, limit, topic), expected)
    assert.equal(compactBrief(expected, limit, topic), expected)
  }
})

test('keep number order, precision, strictness, case-sensitive units and timing', () => {
  for (const [text, limit] of [
    ['Please check the report under 2.50 ms after 3 retries.', 7],
    ['Perform a check of the upload at most 12 MB before 7pm.', 7],
    ['Your assignment is to test 3G latency below 2s after 4 retries.', 8],
    ['Please verify the 90th percentile remains at least 45 ms.', 6],
  ] as const) {
    const result = compactBrief(text, limit)
    assert.ok(wordCount(result) <= limit, text)
    assert.ok(preservesCheck(text, result), text)
  }
})

test('return every word of unsafe, unsupported or infeasible assignments for actual repair', () => {
  for (const [text, cap, topic] of [
    ['Perform an audit of the badge title.', 3, 'the badge title'],
    ['Please verify the payment badge.', 4, 'ticket color'],
    ['Please review the label "The Station".', 5],
    ['Please review the label “Gate Seven”.', 5],
    ['Please verify the fare.\nWait for Iris.', 6],
    ['Please send READY: I approve A4.', 5],
    ['Please verify the content of https://example.invalid/check', 5],
    ['Please check the measurements after 3 retries.', 2],
    ['Please audit all data.', 0],
    ['Verify the file. Never omit the last entry.', 4],
    ['Please test ticket visibility unless the reader is unavailable.', 5],
    ['Assess the time in The Hague.', 4],
  ] as const) {
    assert.equal(compactBrief(text, cap, topic), text)
  }
})
