import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { readFeed, readHistory } from '../server/feed.ts'
import { snapshotLimits } from '../src/types/feed.ts'
import { sourcePaths } from '../server/paths.ts'

const now = Date.UTC(2026, 11, 25, 12)

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'live-sample-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return sourcePaths({ AGENT_OFFICE_DIR: join(root, 'custom'), OPENCODE_DB: join(root, 'test.db') }, root)
}

for (const [source, limit] of [['Codex', 96], ['Claude Code', 24]] as const) {
  test(source + ' discloses a truncated sample even if every recent session has finished', async t => {
    const paths = await fixture(t)
    const dir = source === 'Codex' ? paths.codex : paths.claude
    await mkdir(dir, { recursive: true })
    async function writeSession(age: number, running = false, id = String(age)) {
      const file = join(dir, age + '.jsonl')
      const at = new Date(now - age * 1000)
      const event = source === 'Codex'
        ? { type: 'event_msg', payload: { type: running ? 'task_started' : 'task_complete' } }
        : running ? { type: 'user', message: {} } : { type: 'assistant', message: { stop_reason: 'end_turn' } }
      const meta = source === 'Codex' ? JSON.stringify({ type: 'session_meta', payload: { id } }) + '\n' : ''
      const record = { ...event, sessionId: id, timestamp: at.toISOString() }
      await writeFile(file, meta + JSON.stringify(record) + '\n')
      await utimes(file, at, at)
    }
    await writeSession(150) // The real-time window excludes this file before applying the sample limit.
    await writeSession(110, true)
    for (let i = 1; i < limit; i++) await writeSession(i)
    const read = () => readFeed('realtime', paths, now, [source])
    const exact = await read()
    assert.deepEqual(exact.sources, [{ name: source, count: 1 }])
    assert.equal(exact.agents.length, 1)
    assert.equal(exact.runtime?.length, limit)

    await writeSession(limit)
    const coverage = 'newest ' + limit + ' files only'
    const truncated = await read()
    assert.equal(truncated.agents.length, 0)
    assert.equal(truncated.runtime?.length, limit)
    assert.ok(truncated.runtime?.every(agent => agent.runtimeStatus === 'completed'))
    assert.deepEqual(truncated.sources, [{ name: source, count: 0, coverage }])
    const snapshot = await readHistory('realtime', [source], paths, now)
    assert.equal(snapshot.capturedAt, now)
    assert.equal(snapshot.range, 'realtime')
    assert.deepEqual(snapshot.sources, [{ name: source, count: limit + 1 }])
    assert.deepEqual(snapshot.agents.filter(agent => agent.runtimeStatus === 'running'), exact.agents)
    assert.equal(snapshot.agents.length, limit + 1)
    assert.deepEqual(await read(), truncated)

    const history = await readFeed('day', paths, now, [source])
    assert.equal(history.agents.length, limit)
    assert.deepEqual(history.sources, [{ name: source, count: limit, coverage }])

    await writeSession(0, false, '1')
    const duplicate = await read()
    assert.deepEqual(duplicate.sources, [{ name: source, count: 0, coverage, note: 'Duplicate ID reconciled' }])
  })
}

for (const schema of ['classic', 'v2'] as const) {
  test('OpenCode ' + schema + ' only counts in-range unarchived sessions toward sample overflow', async t => {
    const paths = await fixture(t)
    const db = new DatabaseSync(paths.opencode)
    try {
      if (schema === 'v2') db.exec(`CREATE TABLE session_v2(
        id, parent_id, model, agent, time_updated, time_busy, time_idle, idle_outcome, time_archived
      )`)
      else db.exec(`CREATE TABLE session(id, parent_id, time_updated, time_archived);
        CREATE TABLE records(session_id, data, time_created);
        CREATE VIEW message AS SELECT session_id, json(data) AS data, time_created FROM records`)
      function add(age: number, running = false, archived = false) {
        const id = 'session-' + age
        const at = now - age * 1000
        const archivedAt = archived ? now : null
        if (schema === 'v2') {
          db.prepare("INSERT INTO session_v2 VALUES(?,NULL,'{}',NULL,?,?,?,?,?)")
            .run(id, at, at - 1, running ? null : at, running ? null : 'completed', archivedAt)
        } else {
          db.prepare('INSERT INTO session VALUES(?,NULL,?,?)').run(id, at, archivedAt)
          const state = running ? { role: 'assistant' } : { finish: 'stop', time: { completed: at } }
          db.prepare('INSERT INTO records VALUES(?,?,?)').run(id, JSON.stringify(state), at)
        }
      }
      db.exec('BEGIN')
      add(0, true, true) // Archived and newest.
      add(121) // Outside the Real-time window.
      add(120, true) // Exactly on the inclusive boundary.
      for (let i = 1; i < 24; i++) add(i)
      db.exec('COMMIT')

      const read = () => readFeed('realtime', paths, now, ['OpenCode'])
      const exact = await read()
      assert.deepEqual(exact.sources, [{ name: 'OpenCode', count: 1 }])
      assert.equal(exact.runtime?.length, 24)
      assert.equal(exact.agents[0].updatedAt, now - 120000)

      add(24)
      const coverage = 'newest 24 sessions only'
      const over = await read()
      assert.deepEqual(over.sources, [{ name: 'OpenCode', count: 0, coverage }])
      assert.equal(over.runtime?.length, 24)
      assert.ok(over.runtime?.every(agent => agent.runtimeStatus === 'completed'))
      const snapshot = await readHistory('realtime', ['OpenCode'], paths, now)
      assert.deepEqual(snapshot.sources, [{ name: 'OpenCode', count: 25 }])
      assert.deepEqual(snapshot.agents.filter(agent => agent.runtimeStatus === 'running'), exact.agents)
      assert.deepEqual(await read(), over)
      if (schema === 'classic') {
        // The day range includes this older ID. Reading its message before limiting the sample would fail.
        db.exec("UPDATE records SET data='invalid' WHERE session_id='session-121'")
        assert.throws(() => db.prepare("SELECT data FROM message WHERE session_id='session-121'").get())
      }
      const day = await readFeed('day', paths, now, ['OpenCode'])
      assert.deepEqual(day.sources, [{ name: 'OpenCode', count: 24, coverage }])
      assert.equal(day.agents.length, 24)

      const table = schema === 'v2' ? 'session_v2' : 'session'
      db.prepare('UPDATE ' + table + ' SET time_archived = ? WHERE id = ?').run(now, 'session-24')
      assert.deepEqual((await read()).sources, exact.sources)
      db.exec('BEGIN')
      for (let i = 25; i <= 97; i++) add(i)
      db.exec('COMMIT')
      const capped = await readHistory('realtime', ['OpenCode'], paths, now)
      assert.equal(capped.agents.length, snapshotLimits.OpenCode)
      assert.equal(capped.sources[0].coverage, 'newest 96 sessions only')
      assert.equal(snapshot.agents.length, 25)
    } finally {
      db.close()
    }
  })
}

test('a bounded file snapshot never renews stale sessions or fabricates missing model metadata', async t => {
  const paths = await fixture(t)
  const stamp = new Date(now - 121000)
  await mkdir(paths.claude, { recursive: true })
  for (let i = 0; i <= snapshotLimits['Claude Code']; i++) {
    const file = join(paths.claude, i + '.jsonl')
    await writeFile(file, JSON.stringify({ type: 'user', message: { content: 'private fixture' }, timestamp: stamp.toISOString() }))
    await utimes(file, stamp, stamp)
  }
  const sample = await readHistory('hour', ['Claude Code'], paths, now)
  assert.deepEqual(sample.sources, [{ name: 'Claude Code', count: 96, coverage: 'newest 96 files only' }])
  assert.ok(sample.agents.every(a => a.runtimeStatus === 'stale' && a.model === 'Unknown' && a.modelType === 'unknown'))
  assert.doesNotMatch(JSON.stringify(sample), /private fixture|jsonl/)
  assert.deepEqual((await readHistory('realtime', ['Claude Code'], paths, now)).agents, [])
  assert.deepEqual((await readHistory('hour', [], paths, now)).sources, [])
})

test('the on-demand history API requires a window and explicit native sources and never starts Atlas', async t => {
  const paths = await fixture(t)
  const original = process.env.CODEX_HOME
  process.env.CODEX_HOME = join(paths.codex, '..')
  t.after(() => {
    if (original === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = original
  })
  await mkdir(paths.codex, { recursive: true })
  await writeFile(join(paths.codex, 'one.jsonl'), JSON.stringify({
    type: 'event_msg', payload: { type: 'task_started', text: 'private test text' },
  }))
  const api = createApi(() => { throw Error('Unexpected Atlas request') })
  const server = createServer((req, res) => void api(req, res, () => res.writeHead(404).end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); api.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const url = 'http://127.0.0.1:' + address.port + '/api/office/history?'
  const headers = { 'X-Agent-Office': '1' }
  const valid = 'range=realtime&sources=Codex'
  assert.equal((await fetch(url + valid)).status, 403)
  for (const query of ['range=day', 'sources=Codex', 'range=hour&sources=Custom+JSON',
    'range=unknown&sources=Codex', valid + '&sources=OpenCode', 'range=hour&sources=Codex,Codex']) {
    assert.equal((await fetch(url + query, { headers })).status, 400)
  }
  const response = await fetch(url + valid, { headers })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const snapshot = await response.json()
  assert.deepEqual(snapshot.sources, [{ name: 'Codex', count: 1 }])
  assert.equal(snapshot.agents[0].runtimeStatus, 'running')
  assert.doesNotMatch(JSON.stringify(snapshot), /private test text|jsonl/)
})
