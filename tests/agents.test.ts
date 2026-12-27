import { test } from 'node:test'
import assert from 'node:assert/strict'
import { filterAgents, initialFilters } from '../src/types/agent.ts'
import { sampleAgents } from '../src/data/agents.ts'

test('filters intersect across departments, deployment types, harnesses and skills', () => {
  assert.equal(filterAgents(sampleAgents, initialFilters).length, 25)
  const dev = { ...initialFilters, department: 'Dev' as const }
  assert.equal(filterAgents(sampleAgents, dev).length, 4)
  assert.deepEqual(
    filterAgents(sampleAgents, { ...dev, modelType: 'local', harness: 'OpenCode', search: 'TEST' }).map(
      (a) => a.name,
    ),
    ['Byte'],
  )
})
