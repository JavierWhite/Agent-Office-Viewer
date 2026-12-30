import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { loadRoster } from '../server/roster.ts'
import { configureCrew, crew, defaults, leads } from '../src/data/crew.ts'
import { clearSessions, finishedSessions, isCleared, spareSpecialists } from '../src/engine/tidy.ts'
import type { Agent } from '../src/types/agent.ts'

const now = Date.UTC(2026, 11, 30)
const session = (id: string, status: Agent['status'], extra: Partial<Agent> = {}): Agent => ({
  id, name: id, status, department: 'Dev', model: 'm', modelType: 'cloud', harness: 'Codex', skills: [], updatedAt: now, ...extra,
})

test('only finished sessions without active subagents can be cleared', () => {
  const agents = [
    session('done', 'idle', { runtimeStatus: 'completed' }), session('stale', 'idle', { runtimeStatus: 'stale' }),
    session('failed', 'error'), session('busy', 'working'), session('asking', 'waiting'),
    session('root', 'idle'), session('middle', 'idle', { parentAgentId: 'root' }),
    session('leaf', 'working', { parentAgentId: 'middle' }), session('spent', 'idle', { parentAgentId: 'root' }),
    session('loop-a', 'idle', { parentAgentId: 'loop-b' }), session('loop-b', 'idle', { parentAgentId: 'loop-a' }),
    session('office:pixel', 'idle'),
  ]
  assert.deepEqual(finishedSessions(agents).map(a => a.id), ['done', 'stale', 'spent', 'loop-a', 'loop-b'])
})

test('a cleared session returns on new activity and old entries expire', () => {
  const done = session('done', 'idle')
  const cleared = clearSessions({ ancient: now - 32 * 24 * 3600000, recent: now - 1000 }, [done], now)
  assert.deepEqual(cleared, { recent: now - 1000, done: now })
  assert.equal(isCleared(done, cleared), true)
  assert.equal(isCleared({ ...done, updatedAt: now + 1 }, cleared), false)
  assert.equal(isCleared({ ...done, status: 'working' }, cleared), false)
  assert.equal(isCleared({ ...done, status: 'error' }, cleared), false)
  assert.equal(isCleared(session('constructor', 'idle'), cleared), false)
})

test('spare specialists leave leads and the most recently used member of every team', () => {
  const lead = leads[0]
  const team = defaults.filter(a => a.parentAgentId === lead.id && a.rank === 'worker')
  const recent = team.at(-1)!
  const missions = [{ events: [{ by: recent.id, kind: 'work' as const, text: '', at: now }] }]
  const idle: Agent[] = defaults.map(a => ({ ...a, status: 'idle' }))
  const spare = spareSpecialists(idle, missions).map(s => s.agent)
  for (const { id } of leads) assert.equal(defaults.filter(a => a.parentAgentId === id && a.rank === 'worker' &&
    !spare.some(s => s.id === a.id)).length, 1)
  assert.ok(!spare.some(a => a.id === recent.id || a.rank !== 'worker'))
  const busy = idle.map(a => a.id === team[0].id ? { ...a, status: 'working' as const } : a)
  const rest = spareSpecialists(busy, missions)
  assert.deepEqual(rest.filter(s => s.agent.parentAgentId === lead.id).map(s => [s.agent.id, s.used]),
    team.slice(1).map(a => [a.id, a.id === recent.id]))
})

test('the office moves the listed specialists to reserve together and undo restores them', t => {
  const dir = mkdtempSync(join(tmpdir(), 'tidy-test-'))
  const office = new Dispatch(dir)
  t.after(() => { configureCrew({ additions: [], removed: [] }); rmSync(dir, { recursive: true, force: true }) })
  const ids = spareSpecialists(crew.map(a => ({ ...a, status: 'idle' })), []).map(s => s.agent.id)
  assert.ok(ids.length)
  for (const bad of [[], undefined, ['office:atlas'], [leads[0].id], ['missing'], [ids[0], ids[0]]])
    assert.throws(() => office.changeRoster({ action: 'tidy', ids: bad }))
  const everyone = crew.filter(a => a.rank === 'worker').map(a => a.id)
  assert.throws(() => office.changeRoster({ action: 'tidy', ids: everyone }), /needs a specialist/)
  assert.deepEqual(office.roster.removed, [])
  office.changeRoster({ action: 'tidy', ids })
  assert.deepEqual(loadRoster(dir).removed, ids)
  assert.ok(!crew.some(a => ids.includes(a.id)))
  office.changeRoster({ action: 'untidy', ids })
  assert.deepEqual(loadRoster(dir).removed, [])
  assert.throws(() => office.changeRoster({ action: 'untidy', ids }), /team changed/)
})
