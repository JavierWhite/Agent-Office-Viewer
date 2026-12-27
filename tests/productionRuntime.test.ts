import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readFeed } from '../server/feed.ts'
import { sourcePaths } from '../server/paths.ts'
import { nativeAgent, transcript } from '../server/session.ts'
import { snapshot } from '../server/snapshots.ts'

const now = Date.now()
function session(id: string, parent?: string, nickname?: string) {
  return JSON.stringify({
    type: 'session_meta',
    payload: {
      id, agent_nickname: nickname, cwd: 'fixture-private-directory',
      source: { subagent: { thread_spawn: { parent_thread_id: parent, agent_path: '/fixture-private' } } },
    },
  })
}
function event(type: string, at = now, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    type: 'event_msg', timestamp: new Date(at).toISOString(),
    payload: { type, task_id: 'fixture-private-task', text: 'fixture-private-message', ...extra },
  })
}

test('runtime identities use reported names or a descriptive fallback and preserve nested relationships', () => {
  const read = (id: string, parent?: string, name?: string) =>
    transcript('Codex', [session(id, parent, name), event('task_started')], id, now, now)
  const root = read('fixture-private-root')
  const child = read('fixture-private-child', 'fixture-private-root', 'Sage')
  const nested = read('fixture-private-grandchild', 'fixture-private-child')
  const rejected = read('fixture-private-invalid', undefined, 'fixture-private unsafe/name')
  assert.equal(child.name, 'Sage')
  assert.equal(child.parentAgentId, root.id)
  assert.equal(nested.parentAgentId, child.id)
  assert.equal(new Set([root.id, child.id, nested.id]).size, 3)
  for (const agent of [root, child, nested, rejected]) {
    assert.equal(agent.runtimeStatus, 'running')
    assert.ok(agent.name.trim())
    assert.doesNotMatch(agent.name, /^(Codex|Claude|Open) [A-F0-9]{3}$/i)
    assert.doesNotMatch(JSON.stringify(agent), /fixture-private/)
  }
})

test('native lifecycle distinguishes a silent source from explicit completion, failure or cancellation', () => {
  const metadata = session('source')
  const active = [metadata, event('task_started')]
  assert.equal(transcript('Codex', [metadata], 'source', now, now).runtimeStatus, 'unknown')
  assert.equal(transcript('Codex', active, 'source', now, now + 121000).runtimeStatus, 'stale')
  for (const [record, expected] of [
    [event('task_complete'), 'completed'], [event('task_complete', now, { error: 'fixture-private failure' }), 'failed'],
    [event('turn_aborted'), 'cancelled'], [event('request_user_input'), 'waiting'],
  ]) {
    const parsed = transcript('Codex', [...active, record], 'source', now, now)
    assert.equal(parsed.runtimeStatus, expected)
    assert.doesNotMatch(JSON.stringify(parsed), /fixture-private/)
  }
  assert.equal(transcript('Claude Code', [], 'source', now, now).runtimeStatus, 'unknown')
  const interrupted = JSON.stringify({ type: 'system', subtype: 'turn_duration' })
  const user = JSON.stringify({ type: 'user', message: { content: 'fixture-private' } })
  assert.equal(transcript('Claude Code', [user, interrupted], 'source', now, now).runtimeStatus, 'unknown')
})

test('a new harness may report explicit lifecycle without exposing private task text', () => {
  const data = {
    id: 'fixture', name: 'Helio', harness: 'Synthetic', status: 'waiting', parentAgentId: 'root',
    runtimeTask: 'fixture-private-task', runtimeStatus: 'queued', transcript: 'fixture-private-transcript',
  }
  const parsed = snapshot(data, now)
  assert.equal(parsed.parentAgentId, 'root')
  assert.equal(parsed.runtimeStatus, 'queued')
  assert.doesNotMatch(JSON.stringify(parsed), /fixture-private/)
  assert.throws(() => snapshot({ ...data, runtimeStatus: 'maybe' }, now))
})

test('malformed or sensitive identifiers and metadata stay outside public records', () => {
  const data = { id: 'fixture', name: 'Helio', harness: 'Synthetic', status: 'working' }
  const bad = [
    'sk-fixture-1234', 'ghp_mockValue', 'api_key_fixture', 'Bearer fake', 'token-example',
    'notes/fixture', 'C:\\fixture\\log', 'https://example.invalid', 'echo fixture', 'a'.repeat(128),
  ]
  for (const value of bad) {
    for (const key of ['id', 'name', 'harness'])
      assert.throws(() => snapshot({ ...data, [key]: value }, now), /Invalid agent/)
    const parsed = snapshot({
      ...data, parentAgentId: value, role: value, model: value, tool: value,
      skills: [value, 'Painting'], runtimeTask: value,
    }, now)
    assert.equal(parsed.parentAgentId, undefined)
    assert.equal(parsed.role, undefined)
    assert.equal(parsed.model, 'Unknown')
    assert.equal(parsed.tool, undefined)
    assert.deepEqual(parsed.skills, ['Painting'])
    assert.equal(JSON.stringify(parsed).includes(value), false)
    const native = nativeAgent({ id: 'source', harness: 'Codex', runtimeStatus: 'running', updatedAt: now, model: value }, now)
    assert.equal(native.model, 'Unknown')
  }
  for (const tool of ['Blender', 'UE5', 'Playwright', 'Browser', 'Terminal', 'VS Code'])
    assert.equal(snapshot({ ...data, tool }, now).tool, tool)
})

test('a newer completion supersedes a duplicate active record before real-time filtering', async t => {
  const root = await mkdtemp(join(tmpdir(), 'office-synthetic-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const paths = sourcePaths({ AGENT_OFFICE_DIR: join(root, 'agents'), OPENCODE_DB: join(root, 'test.db') }, root)
  await mkdir(paths.codex, { recursive: true })
  const metadata = session('duplicate')
  await writeFile(join(paths.codex, 'a.jsonl'), [metadata, event('task_started', now - 3000)].join('\n'))
  await writeFile(join(paths.codex, 'b.jsonl'), [metadata, event('task_complete', now - 1000)].join('\n'))
  const all = await readFeed('hour', paths, now)
  assert.equal(all.agents.length, 1)
  assert.equal(all.agents[0].runtimeStatus, 'completed')
  const current = await readFeed('realtime', paths, now)
  assert.equal(current.agents.length, 0)
  assert.equal(current.sources.reduce((n, s) => n + s.count, 0), 0)
  assert.deepEqual(current.runtime?.map(a => [a.id, a.runtimeStatus]), [[all.agents[0].id, 'completed']])
})

test('legacy working seats are distinct from confirmed running workers in both local feeds', async t => {
  const root = await mkdtemp(join(tmpdir(), 'office-synthetic-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const paths = sourcePaths({ AGENT_OFFICE_DIR: join(root, 'agents'), OPENCODE_DB: join(root, 'test.db') }, root)
  await mkdir(paths.custom, { recursive: true })
  const legacy = { id: 'legacy', name: 'Helio', status: 'working', harness: 'Synthetic' }
  const confirmed = { ...legacy, id: 'confirmed', name: 'Azure', runtimeStatus: 'running' }
  await writeFile(join(paths.custom, 'seats.json'), JSON.stringify([legacy, confirmed]))
  for (const range of ['day', 'realtime'] as const) {
    const { agents, runtime } = await readFeed(range, paths, Date.now())
    const active = (runtime ?? agents).filter(a => a.runtimeStatus === 'running')
    assert.deepEqual(active.map(a => a.id), ['confirmed'])
    assert.equal(agents.find(a => a.id === legacy.id)?.status, 'working')
    assert.equal((runtime ?? agents).find(a => a.id === legacy.id)?.runtimeStatus ?? 'unknown', 'unknown')
  }
})
