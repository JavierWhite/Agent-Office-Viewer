import { test } from 'node:test'
import assert from 'node:assert/strict'
import { health } from '../src/engine/health.ts'
import { serviceStaleAfter, type Service } from '../src/types/services.ts'

test('a missed heartbeat or disconnected stream never presents cached health as current', () => {
  const now = Date.now()
  const s: Service = {
    id: 'fixture', version: 1, name: 'Test', type: 'http', host: '127.0.0.1', port: 8000, path: '/',
    paused: false, checking: false, checkedAt: now, changedAt: now, status: 'alive', stale: false, reason: 'HTTP 200',
  }
  assert.equal(health(s, true, now), 'alive')
  assert.equal(health(s, false, now), 'stale')
  assert.equal(health(s, true, now + serviceStaleAfter), 'stale')
  assert.equal(health({ ...s, stale: true }, true, now), 'stale')
  assert.equal(health({ ...s, checkedAt: undefined }, false, now), 'unknown')
  assert.equal(health({ ...s, status: 'unreachable' }, true, now), 'unreachable')
  assert.equal(health({ ...s, checkedAt: now + 90000 }, true, now), 'stale')
})
