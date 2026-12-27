import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { readFeed } from '../server/feed.ts'
import { sourcePaths } from '../server/paths.ts'
import { transcript } from '../server/session.ts'

const now = Date.now()
const id = '11111111-2222-3333-4444-555555555555'
const parent = 'test-parent'
const log = (type: string, payload: object, ordinal = 10, age = 0) =>
  JSON.stringify({ timestamp: new Date(now - age).toISOString(), ordinal, type, payload })
const meta = (name: string, child = id) => log('session_meta', {
  id: child,
  agent_nickname: 'private alias',
  source: { subagent: { thread_spawn: {
    agent_path: '/private/' + name, parent_thread_id: parent, agent_role: null,
  } } },
  subagent_history_start_ordinal: 10,
  model_provider: 'openai',
}, 0)
const started = log('event_msg', { type: 'task_started' })
const complete = log('event_msg', { type: 'task_complete' }, 12)
function session(...lines: string[]) {
  return transcript('Codex', lines, id, now, now)
}
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-forks-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const paths = sourcePaths({ AGENT_OFFICE_DIR: join(root, 'agents') }, root)
  mkdirSync(paths.codex, { recursive: true })
  return paths
}

test('a fork keeps its native identity and excludes inherited work, models, roles and tools', () => {
  const fork = [
    meta('nova_tresses'),
    log('session_meta', { id: parent, agent_role: 'ceo', model_provider: 'ollama' }, 1),
    log('turn_context', { model: 'inherited' }, 2),
    log('event_msg', { type: 'task_started' }, 3),
    log('response_item', { type: 'function_call', name: 'mcp__blender__render' }, 9),
  ]
  const agent = session(...fork)
  assert.equal(agent.department, 'Art')
  assert.equal(agent.role, 'Hair artist')
  assert.equal(agent.model, 'Unknown')
  assert.equal(agent.tool, undefined)
  assert.equal(agent.status, 'idle')
  assert.equal(agent.parentAgentId, transcript('Codex', [], parent, now, now).id)
  assert.equal(agent.id, session().id)
  assert.doesNotMatch(agent.id, /^office:/)
  const active = session(...fork, started, log('token_usage_record', { thread_id: id, model: 'gpt-test' }),
    log('event_msg', { thread_id: parent, type: 'task_complete' }))
  assert.equal(active.status, 'working')
  assert.equal(active.modelType, 'cloud')
  assert.doesNotMatch(JSON.stringify(active), /private|nova|test-parent|inherited|11111111/i)
})

test('only structured task or role metadata supplies a safe Art job title', () => {
  for (const [job, title] of [
    ['nova_tech', 'Technical artist'], ['nova_couture', 'Costume artist'], ['cast_hair', 'Hair artist'],
    ['art_revision', 'Character artist'], ['art_lead', 'Art Lead'],
  ]) {
    const agent = session(log('session_meta', { id, agent_path: '/private/' + job }), started)
    assert.equal(agent.department, 'Art')
    assert.equal(agent.role, title)
    assert.doesNotMatch(JSON.stringify(agent), /private|nova|cast_hair|art_revision|art_lead/i)
  }
  assert.equal(session(log('session_meta', { id, agent_role: 'technical_artist' })).role, 'Technical artist')
  const other = session(log('event_msg', { type: 'user_message', message: 'nova_tech technical artist' }))
  assert.equal(other.department, 'Dev')
  assert.equal(other.role, undefined)
})

test('late tool results cannot revive a completed or failed turn, but an explicit new turn can', () => {
  const tool = log('response_item', { type: 'custom_tool_call_output', output: 'private' }, 14)
  for (const type of ['task_complete', 'turn_aborted', 'turn_failed']) {
    const lines = [meta('nova_tech'), started, log('event_msg', { type }, 12), tool,
      log('response_item', { type: 'reasoning' }, 15), log('event_msg', { type: 'token_count' }, 16)]
    assert.equal(session(...lines).status, type === 'turn_failed' ? 'error' : 'idle')
    assert.equal(session(...lines, log('event_msg', { type: 'task_started' }, 17)).status, 'working')
  }
  assert.equal(session(complete, log('event_msg', { type: 'task_started' }, 10, 5000)).status, 'idle')
  assert.equal(session(log('event_msg', { type: 'task_started' }, 10, -60000)).status, 'idle')
  assert.equal(session(log('event_msg', { type: 'task_started' }, 10, 130000),
    log('event_msg', { type: 'token_count' })).status, 'idle')
})

test('read bounded live data after multi-megabyte output, with frozen mtime and a partial tail', async (t) => {
  const paths = fixture(t)
  const file = join(paths.codex, 'rollout-' + id + '.jsonl')
  const old = new Date(now - 7200000)
  const lines = [
    meta('nova_couture'),
    log('session_meta', { id: parent }, 1),
    log('response_item', { type: 'message', text: 'x'.repeat(2200000) }, 6),
    log('event_msg', { type: 'item_completed', thread_id: id, item: { type: 'CommandExecution' } }, 11, 2000),
    log('response_item', { type: 'custom_tool_call_output', output: 'x'.repeat(550000) }, 12, 1000),
  ]
  writeFileSync(file, lines.join('\n'))
  utimesSync(file, old, old)
  const feed = await readFeed('realtime', paths, now)
  assert.equal(feed.sources[0].count, 1)
  const [artist] = feed.agents
  assert.equal(artist.role, 'Costume artist')
  assert.equal(artist.updatedAt, now - 1000)
  assert.equal(artist.tool, 'Terminal')
  appendFileSync(file, '\n' + complete + '\n{"type":"response_item"')
  utimesSync(file, old, old)
  assert.equal((await readFeed('realtime', paths, now)).agents.length, 0)
  assert.equal((await readFeed('hour', paths, now)).agents[0].status, 'idle')
})

test('a gap cannot resurrect a completed task left outside the retained tail', async (t) => {
  const paths = fixture(t)
  const file = join(paths.codex, 'rollout-' + id + '.jsonl')
  writeFileSync(file, [
    meta('nova_tech'), started, log('response_item', { type: 'message', text: 'x'.repeat(150000) }),
    complete, log('response_item', { type: 'compaction', data: 'y'.repeat(2000000) }),
    log('event_msg', { type: 'token_count' }),
  ].join('\n'))
  assert.equal((await readFeed('realtime', paths, now)).agents.length, 0)
})

test('a 25-member native team has 25 distinct live identities without creating office residents', async t => {
  const paths = fixture(t)
  for (let i = 0; i < 25; i++) {
    const child = 'test-child-' + i
    writeFileSync(join(paths.codex, child + '.jsonl'), [meta('nova_tech', child), started].join('\n'))
  }
  const { agents, sources } = await readFeed('realtime', paths, now)
  assert.equal(sources[0].count, 25)
  assert.equal(new Set(agents.map(agent => agent.id)).size, 25)
  assert.ok(agents.every(agent => agent.department === 'Art' && !agent.id.startsWith('office:')))
})
