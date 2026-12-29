import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { zstdCompressSync } from 'node:zlib'
import { readFeed } from '../server/feed.ts'
import { sourcePaths } from '../server/paths.ts'
import { usageReader } from '../server/usage.ts'
import { total } from '../src/engine/usage.ts'

const now = Date.UTC(2026, 11, 25, 12)
const org = join('1b0c8f52-6a10-4a5e-9f43-0c1d2e3f4a5b', '7d9e0a11-2b3c-4d5e-8f60-718293a4b5c6')
const stamp = (at = now) => new Date(at).toISOString()
const jsonl = (...rows: unknown[]) => rows.map(row => JSON.stringify(row) + '\n').join('')

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'desktop-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const paths = sourcePaths({ AGENT_OFFICE_DIR: join(root, 'custom'), OPENCODE_DB: join(root, 'open.db') }, root, 'linux')
  function write(path: string, data: string | Buffer) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
    utimesSync(path, now / 1000, now / 1000)
    return path
  }
  const cowork = join(paths.claudeDesktop[0], 'local-agent-mode-sessions', org)
  return { root, paths, write, cowork, usage: usageReader(paths, join(root, 'office')) }
}
function claude(id: string, output: number, extra: object = {}) {
  return { type: 'assistant', timestamp: stamp(), sessionId: 'inner', ...extra, message: {
    id, model: 'claude-test', stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'mcp__workspace__bash' }],
    usage: { input_tokens: 100, output_tokens: output },
  } }
}
function audit(id: string, output: number) {
  const { timestamp, sessionId, message } = claude(id, output)
  return { type: 'assistant', _audit_timestamp: timestamp, session_id: sessionId, message: { ...message, stop_reason: null } }
}
const meta = (id: string, extra: object = {}) => ({ type: 'session_meta', timestamp: stamp(),
  payload: { id, originator: 'Codex Desktop', source: 'vscode', model_provider: 'openai', ...extra } })
const record = (response_id: string) => ({ type: 'token_usage_record', timestamp: stamp(),
  payload: { response_id, model: 'gpt-test', usage: { input_tokens: 100, output_tokens: 30 } } })
const summary = (total_tokens: number) => ({ type: 'event_msg', timestamp: stamp(), payload: { type: 'token_count', info: {
  total_token_usage: { total_tokens }, last_token_usage: { input_tokens: 10, output_tokens: 2 },
} } })
const started = { type: 'event_msg', timestamp: stamp(), payload: { type: 'task_started', turn_id: 'one' } }
const uuid = (n: number) => '019b0000-0000-7000-8000-00000000000' + n

test('desktop data folders cover macOS, both Windows installs, Linux and an override', t => {
  const { root } = fixture(t)
  assert.deepEqual(sourcePaths({}, root, 'darwin').claudeDesktop,
    ['Claude', 'Claude-3p'].map(name => join(root, 'Library', 'Application Support', name)))
  assert.deepEqual(sourcePaths({}, root, 'linux').claudeDesktop[0], join(root, '.config', 'Claude'))
  const local = join(root, 'AppData', 'Local')
  assert.deepEqual(sourcePaths({}, root, 'win32').claudeDesktop,
    [join(root, 'AppData', 'Roaming', 'Claude'), join(local, 'Claude-3p')])
  mkdirSync(join(local, 'Packages', 'Claude_abc'), { recursive: true })
  mkdirSync(join(local, 'Packages', 'Other_abc'))
  const packaged = sourcePaths({}, root, 'win32').claudeDesktop
  assert.equal(packaged.length, 4)
  assert.ok(packaged.includes(join(local, 'Packages', 'Claude_abc', 'LocalCache', 'Roaming', 'Claude')))
  assert.deepEqual(sourcePaths({ CLAUDE_DESKTOP_DIR: 'here' }, root, 'win32').claudeDesktop, ['here'])
})

test('Cowork sessions count each message once across transcript, subagent and audit copies', async t => {
  const { cowork, write, usage } = fixture(t)
  const project = join(cowork, 'local_one', '.claude', 'projects', '-sessions-x')
  write(join(project, 'inner.jsonl'), jsonl(claude('a', 2), claude('a', 50), claude('b', 20)))
  write(join(project, 'inner', 'subagents', 'agent-x.jsonl'), jsonl(claude('c', 5)))
  // The audit copy holds partial counts and can be written last.
  write(join(cowork, 'local_one', 'audit.jsonl'), jsonl(audit('a', 1), audit('b', 1)))
  write(join(cowork, 'agent', 'local_vm', 'audit.jsonl'), jsonl(audit('vm', 7)))
  write(join(cowork, 'local_one', 'outputs', 'data.jsonl'), jsonl(claude('user-file', 999)))
  write(join(cowork, 'spaces', 'local_x', 'audit.jsonl'), jsonl(audit('other', 999)))
  const { periods, notes } = await usage(now)
  assert.equal(periods.hour.length, 1)
  const [row] = periods.hour
  assert.equal(row.harness, 'Claude Desktop')
  assert.equal(row.records, 4)
  assert.equal(row.output, 50 + 20 + 5 + 7)
  assert.deepEqual(notes, [])
})

test('Cowork sessions appear as one agent with their subagents and finish on a result', async t => {
  const { cowork, write, paths } = fixture(t)
  const project = join(cowork, 'local_one', '.claude', 'projects', '-sessions-x')
  const old = write(join(project, 'first.jsonl'), jsonl(claude('z', 1, { timestamp: stamp(now - 60000) })))
  utimesSync(old, now / 1000 - 60, now / 1000 - 60)
  write(join(project, 'inner.jsonl'), jsonl(claude('a', 2)))
  write(join(project, 'inner', 'subagents', 'agent-x.jsonl'), jsonl(claude('c', 5, { isSidechain: true, agentId: 'x' })))
  const vm = write(join(cowork, 'local_vm', 'audit.jsonl'), jsonl(audit('vm', 7)))
  const read = () => readFeed('realtime', paths, now, ['Claude Desktop'])
  const { agents, sources } = await read()
  assert.deepEqual(sources, [{ name: 'Claude Desktop', count: 3 }])
  const child = agents.find(agent => agent.parentAgentId)
  assert.ok(child && agents.some(agent => agent.id === child.parentAgentId))
  for (const agent of agents) {
    assert.equal(agent.harness, 'Claude Desktop')
    assert.equal(agent.status, 'working')
    assert.equal(agent.tool, 'Terminal')
    assert.equal(agent.model, 'claude-test')
  }
  assert.doesNotMatch(JSON.stringify(agents), /local_|sessions-x/)
  write(vm, jsonl(audit('vm', 7), { type: 'result', subtype: 'success', is_error: false, _audit_timestamp: stamp() }))
  assert.equal((await read()).agents.length, 2)
  write(vm, jsonl({ type: 'result', subtype: 'error_during_execution', _audit_timestamp: stamp() }))
  assert.ok((await read()).runtime?.some(agent => agent.runtimeStatus === 'failed'))
})

test('sessions from either desktop app are labelled while sharing the command line folders', async t => {
  const { paths, write, usage } = fixture(t)
  write(join(paths.codex, `rollout-${uuid(1)}.jsonl`), jsonl(meta(uuid(1)), started, record('one')))
  write(join(paths.codex, `rollout-${uuid(2)}.jsonl`), jsonl(meta(uuid(2), { originator: 'codex_cli_rs' }), started, record('two')))
  write(join(paths.claude, 'p', 'a.jsonl'), jsonl(claude('a', 5, { sessionId: 'a', entrypoint: 'claude-desktop' })))
  write(join(paths.claude, 'p', 'b.jsonl'), jsonl(claude('b', 5, { sessionId: 'b', entrypoint: 'cli' })))
  const { agents } = await readFeed('realtime', paths, now)
  for (const harness of ['Codex', 'Claude Code'])
    assert.deepEqual(agents.filter(agent => agent.harness === harness).map(agent => !!agent.desktop).sort(), [false, true])
  const { periods } = await usage(now)
  assert.deepEqual(periods.hour.map(row => [row.harness, total(row), row.desktop]),
    [['Codex', 260, 130], ['Claude Code', 210, 105]])
})

test('archived and compressed Codex sessions keep their usage and history without double counting', async t => {
  const { paths, write, usage } = fixture(t)
  const name = `rollout-${uuid(1)}.jsonl`
  const active = write(join(paths.codex, '2026', '12', '25', name), jsonl(meta(uuid(1)), started, record('one')))
  assert.equal((await usage(now)).periods.hour[0].records, 1)
  mkdirSync(paths.codexArchive, { recursive: true })
  renameSync(active, join(paths.codexArchive, name))
  assert.equal((await usage(now)).periods.hour[0].records, 1)
  const filler = { type: 'response_item', payload: { content: 'x'.repeat(1500000) } }
  const text = jsonl(meta(uuid(2)), record('two'), filler, started, record('three'))
  const plain = join(paths.codex, `rollout-${uuid(2)}.jsonl`)
  write(plain + '.zst', zstdCompressSync(Buffer.from(text)))
  assert.equal((await usage(now)).periods.hour[0].records, 3)
  assert.equal((await usage(now)).periods.hour[0].records, 3)
  const { agents, sources } = await readFeed('day', paths, now, ['Codex'])
  assert.deepEqual(sources, [{ name: 'Codex', count: 2 }])
  assert.ok(agents.every(agent => agent.desktop && agent.model === 'gpt-test' && agent.status === 'working'))
  write(plain, text)
  assert.equal((await usage(now)).periods.hour[0].records, 3)
  assert.equal((await readFeed('day', paths, now, ['Codex'])).sources[0].note, undefined)
  write(join(paths.codex, `rollout-${uuid(3)}.jsonl.zst`), 'broken')
  assert.equal((await readFeed('day', paths, now, ['Codex'])).agents.length, 2)
  assert.match((await usage(now)).notes.join(), /Codex has unreadable files/)
})

test('a resumed older Codex thread keeps usage from before per-response records', async t => {
  const { paths, write, usage } = fixture(t)
  const model = { type: 'turn_context', timestamp: stamp(), payload: { model: 'gpt-test' } }
  const rows = [model, summary(12), summary(24), record('one'), summary(154)]
  write(join(paths.codex, 'old.jsonl'), jsonl(meta(uuid(1)), ...rows))
  assert.equal(total((await usage(now)).periods.hour[0]), 24 + 130)
  // A fork repeats its parent's last summary before its own first response.
  write(join(paths.codex, 'fork.jsonl'), jsonl(meta(uuid(2), { forked_from_id: uuid(1) }), model, summary(154), record('two'), summary(284)))
  assert.equal(total((await usage(now)).periods.hour[0]), 24 + 260)
})

test('Claude Code workflow agents nested below a session are metered', async t => {
  const { paths, write, usage } = fixture(t)
  write(join(paths.claude, 'p', 'session', 'subagents', 'workflows', 'wf', 'agent-a.jsonl'), jsonl(claude('a', 5)))
  assert.equal((await usage(now)).periods.hour[0].records, 1)
})
