import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { utimesSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { readFeed } from '../server/feed.ts'
import { openCodeAgents } from '../server/opencode.ts'
import { departmentForRole, transcript } from '../server/session.ts'
import { snapshot } from '../server/snapshots.ts'
import { sourcePaths } from '../server/paths.ts'

const now = Date.now()
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'office-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return sourcePaths({ AGENT_OFFICE_DIR: join(root, 'agents'), OPENCODE_DB: join(root, 'test.db') }, root)
}
function log(...items: unknown[]) {
  return items.map((item) => JSON.stringify(item))
}
test('normalizes nested Codex sessions and ignores conversations and incomplete lines', () => {
  const lines = log(
    {
      type: 'session_meta',
      payload: {
        id: 'child',
        model_provider: 'openai',
        source: { subagent: { thread_spawn: { parent_thread_id: 'private-id' } } },
      },
    },
    { type: 'turn_context', payload: { model: 'gpt-5', cwd: 'private-dir' } },
    { type: 'event_msg', payload: { type: 'task_started', text: 'private prompt' } },
  )
  const child = transcript('Codex', [...lines, '{"incomplete":'], 'child', now, now)
  assert.equal(child.parentAgentId, transcript('Codex', [], 'private-id', now, now).id)
  assert.equal(child.status, 'working')
  assert.equal(child.modelType, 'cloud')
  assert.doesNotMatch(JSON.stringify(child), /private/)
  assert.equal(transcript('Codex', lines, 'child', now, now + 121000).status, 'idle')
  const done = lines.concat(log({ type: 'event_msg', payload: { type: 'task_complete' } }))
  assert.equal(transcript('Codex', done, 'child', now, now).status, 'idle')
  const fork = '00000000-0000-0000-0000-000000000000'
  assert.notEqual(transcript('Codex', lines, fork, now, now).id, child.id)
})
test('Claude Code, custom snapshots and absent sources are independent', async (t) => {
  const paths = fixture(t)
  const nested = join(paths.claude, 'project', 'parent', 'subagents')
  mkdirSync(nested, { recursive: true })
  writeFileSync(
    join(paths.claude, 'project', 'parent.jsonl'),
    log({ type: 'assistant', message: { model: 'claude-x', stop_reason: 'end_turn' } })[0],
  )
  writeFileSync(
    join(nested, 'child.jsonl'),
    log({ type: 'assistant', message: { content: [{ name: 'AskUserQuestion' }] } })[0],
  )
  mkdirSync(paths.custom)
  writeFileSync(
    join(paths.custom, 'third.json'),
    JSON.stringify([
      {
        id: 'agent-1',
        name: 'Foo',
        harness: 'Any tool',
        department: 'Art',
        status: 'working',
        other: 'private',
      },
      { id: 'agent-2', name: 'Bar', harness: 'Any tool', parentAgentId: 'agent-1', status: 'error' },
      { name: 'bad' },
    ]),
  )
  const { agents, sources } = await readFeed('hour', paths)
  assert.equal(agents.length, 4)
  assert.equal(
    agents.find((a) => a.status === 'waiting')?.parentAgentId,
    agents.find((a) => a.status === 'idle')?.id,
  )
  assert.equal(agents[2].modelType, 'unknown')
  assert.equal(agents[3].parentAgentId, agents[2].id)
  assert.match(sources[4].note || '', /invalid/)
  assert.doesNotMatch(JSON.stringify(agents), /private/)
  assert.equal((await readFeed('hour', paths, now + 7200000)).agents.length, 2)
})
test('OpenCode reads the classic and v2 databases and skips archived sessions', (t) => {
  const { opencode } = fixture(t)
  const db = new DatabaseSync(opencode)
  db.exec(`CREATE TABLE session(id,parent_id,time_updated,time_archived);
    CREATE TABLE message(session_id,data,time_created);
    INSERT INTO session VALUES('one',NULL,45,NULL),('gone',NULL,50,51);
    INSERT INTO message VALUES('one','{"modelID":"local-model","providerID":"ollama","time":{"completed":42}}',44);`)
  const [agent] = openCodeAgents(opencode, 30, 50)
  assert.equal(agent.modelType, 'local')
  assert.equal(agent.status, 'idle')
  db.exec(`CREATE TABLE session_v2(id,parent_id,model,agent,time_updated,time_busy,time_idle,idle_outcome,time_archived);
    INSERT INTO session_v2 VALUES('two','one','{"id":"gpt-5","providerID":"openai"}','plan',49,48,37,NULL,NULL);`)
  db.close()
  const [other] = openCodeAgents(opencode, 30, 50)
  assert.equal(other.modelType, 'cloud')
  assert.equal(other.department, 'Management')
  assert.equal(other.parentAgentId, agent.id)
  assert.equal(other.status, 'working')
  assert.deepEqual(openCodeAgents(opencode, 51, 52), [])
})
test('arbitrary harness command and snapshot updates use the same ID, without leaking arguments', async (t) => {
  const paths = fixture(t)
  const track = (...args: string[]) =>
    spawnSync(process.execPath, ['server/track.ts', '--id', 'one', '--harness', 'Test Tool', ...args], {
      env: { ...process.env, AGENT_OFFICE_DIR: paths.custom },
      encoding: 'utf8',
    })
  const result = track('--', process.execPath, '-e', 'process.exit(0)', 'private')
  assert.equal(result.status, 0, result.stderr)
  const file = join(paths.custom, readdirSync(paths.custom)[0])
  assert.doesNotMatch(readFileSync(file, 'utf8'), /private/)
  assert.equal((await readFeed('day', paths)).agents[0].status, 'idle')
  assert.equal(track('--', process.execPath, '-e', 'process.exit(7)').status, 7)
  assert.equal((await readFeed('day', paths)).agents[0].status, 'error')
  assert.equal(track('--status', 'waiting').status, 0)
  const { agents } = await readFeed('day', paths)
  assert.deepEqual(
    agents.map((a) => a.status),
    ['waiting'],
  )
})
test('native roles and custom snapshots select the new teams without reading prompt content', () => {
  for (const [role, department] of [
    ['qa_tester', 'QA'],
    ['quality assurance', 'QA'],
    ['security-reviewer', 'Security Reviewer'],
    ['researcher', 'Research'],
    ['explorer', 'Research'],
    ['default', 'Dev'],
  ]) {
    assert.equal(departmentForRole(role), department)
  }
  for (const [team, expected] of [
    ['qa', 'QA'],
    ['security', 'Security Reviewer'],
    ['Security Reviewer', 'Security Reviewer'],
    ['security_reviewer', 'Security Reviewer'],
    ['Research', 'Research'],
  ]) {
    assert.equal(
      snapshot({ id: 'a', name: 'Agent', harness: 'custom', status: 'idle', department: team }, now)
        .department,
      expected,
    )
  }
  const claude = transcript(
    'Claude Code',
    log({ type: 'assistant', agentType: 'security-reviewer', message: { content: [{ text: 'QA' }] } }),
    'a',
    now,
    now,
  )
  assert.equal(claude.department, 'Security Reviewer')
})
test('native software indicators use only known tool names, never private arguments', () => {
  const codex = transcript(
    'Codex',
    log(
      { type: 'session_meta', payload: { agent_role: 'dev_lead' } },
      {
        type: 'response_item',
        payload: { type: 'function_call', name: 'mcp__unreal_engine__inspect', arguments: 'private' },
      },
    ),
    'test',
    now,
    now,
  )
  assert.equal(codex.tool, 'UE5')
  assert.equal(codex.rank, 'lead')
  const claude = transcript(
    'Claude Code',
    log({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'mcp__blender__scene', input: { file: 'private' } }] },
    }),
    'test',
    now,
    now,
  )
  assert.equal(claude.tool, 'Blender')
  const unknown = transcript(
    'Codex',
    log({ type: 'response_item', payload: { type: 'function_call', name: 'private', arguments: 'blender' } }),
    'test',
    now,
    now,
  )
  assert.equal(unknown.tool, undefined)
  assert.doesNotMatch(JSON.stringify([codex, claude, unknown]), /private/)
})
test('snapshots accept office metadata and validate tier', () => {
  const agent = {
    id: 'user',
    name: 'Agent',
    harness: 'Custom',
    status: 'working',
    rank: 'ceo',
    role: 'Orchestrator',
    tool: 'Blender',
  }
  const saved = snapshot(agent, now)
  assert.equal(saved.rank, 'ceo')
  assert.equal(saved.role, agent.role)
  assert.equal(saved.tool, agent.tool)
  assert.throws(() => snapshot({ ...agent, rank: 'bad' }, now))
})
test('active desktop sessions stay in range even when Windows does not update file times', async (t) => {
  const paths = fixture(t)
  mkdirSync(paths.codex, { recursive: true })
  const file = join(paths.codex, 'active.jsonl')
  const events = log({
    type: 'response_item',
    timestamp: new Date(now - 1000).toISOString(),
    payload: { type: 'custom_tool_call', name: 'mcp__blender__render' },
  })
  writeFileSync(file, events[0])
  const old = new Date(now - 9000000)
  utimesSync(file, old, old)
  const current = await readFeed('hour', paths, now)
  assert.equal(current.agents[0].status, 'working')
  assert.equal(current.agents[0].tool, 'Blender')
  assert.equal((await readFeed('hour', paths, now + 125000)).agents[0].status, 'idle')
})

test('Real-time counts only active external sessions, retires completed work and expires old snapshots', async (t) => {
  const paths = fixture(t)
  mkdirSync(paths.codex, { recursive: true })
  mkdirSync(paths.custom)
  const file = join(paths.codex, 'current.jsonl')
  const start = log({ type: 'event_msg', payload: { type: 'task_started' } })
  writeFileSync(file, start[0])
  const custom = join(paths.custom, 'sessions.json')
  writeFileSync(custom, JSON.stringify(['idle', 'waiting', 'error', 'working'].map(status => ({
    name: status, id: 'helper-' + status, harness: 'Local', department: 'Art', status,
  }))))
  const at = Date.now() + 1000
  const current = await readFeed('realtime', paths, at)
  assert.deepEqual(current.sources.map(s => s.count), [1, 0, 0, 0, 2])
  assert.deepEqual(current.agents.map(a => a.status), ['working', 'waiting', 'working'])
  writeFileSync(file, start.concat(log({ type: 'event_msg', payload: { type: 'task_complete' } })).join('\n'))
  assert.equal((await readFeed('realtime', paths, at)).agents.length, 2)
  assert.equal((await readFeed('realtime', paths, at + 121000)).agents.length, 0)
  assert.equal((await readFeed('hour', paths, at + 121000)).agents.length, 5)
})
