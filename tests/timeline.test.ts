import assert from 'node:assert/strict'
import { test } from 'node:test'
import { elapsed, timeline } from '../src/engine/timeline.ts'
import type { Update } from '../src/types/atlas.ts'

const event = (at: number, kind: Update['kind']): Update => ({ at, kind, by: 'office:forge', text: '' })

test('timeline counts parallel reports once each and preserves gaps and end boundaries', () => {
  const trace = timeline([event(4000, 'issue'), event(1000, 'assign'), event(4000, 'work')], 1000, 4000)
  assert.equal(trace.duration, 3000)
  assert.equal(trace.peak, 2)
  assert.deepEqual(trace.bins, [{ total: 1, issues: 0 }, { total: 0, issues: 0 }, { total: 2, issues: 1 }])
})

test('timeline uses real event timestamps for live, instantaneous and long tasks', () => {
  assert.equal(timeline([event(300, 'work')], 300).bins[0].total, 1)
  assert.equal(timeline([], 300).bins[0].total, 0)
  assert.equal(timeline([event(180000, 'work')], 300).bins.length, 40)
  assert.equal(elapsed(0), '0s')
  assert.equal(elapsed(65990), '1m 5s')
  assert.equal(elapsed(3960000), '1h 6m')
})
