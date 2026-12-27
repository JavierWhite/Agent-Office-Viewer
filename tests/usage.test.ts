import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { sourcePaths } from '../server/paths.ts'
import { usageReader } from '../server/usage.ts'
import { harnessTokens, logUsage, safeModel, tokenFields, usageDirectory } from '../server/usageEvents.ts'
import { keyOf, price, remaining, total } from '../src/engine/usage.ts'

const now = Date.UTC(2026, 11, 25, 12)
const hour = 3600000
const stamp = (at = now) => new Date(at).toISOString()
const jsonl = (...rows: unknown[]) => rows.map(r => JSON.stringify(r) + '\n').join('')
const empty = { input: 0, cached: 0, written: 0, output: 0, reasoning: 0 }

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'usage-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const paths = sourcePaths({ AGENT_OFFICE_DIR: join(root, 'custom'), OPENCODE_DB: join(root, 'open.db') }, root)
  const office = join(root, 'office')
  function file(source: 'codex' | 'claude' | 'office', name = 'test.jsonl') {
    const dir = source === 'office' ? office : paths[source]
    mkdirSync(dir, { recursive: true })
    return join(dir, name)
  }
  return { root, paths, file, read: usageReader(paths, office) }
}
function response(response_id: string, at = now, input_tokens = 100) {
  return { type: 'token_usage_record', timestamp: stamp(at), ordinal: 25,
    payload: { response_id, model: 'gpt-test', usage: {
      input_tokens, cached_input_tokens: 10, output_tokens: 30, reasoning_output_tokens: 20,
    } } }
}
function summary(total_tokens: number, at = now) {
  return { type: 'event_msg', timestamp: stamp(at), payload: { type: 'token_count', info: {
    total_token_usage: { total_tokens },
    last_token_usage: { input_tokens: 10, output_tokens: 2, cached_input_tokens: 7 },
  } } }
}
function assistant(id: string, at: number, output_tokens: number, costUSD?: number) {
  return { type: 'assistant', timestamp: stamp(at), costUSD, message: {
    id, model: 'claude-test', content: [{ text: 'private text' }], usage: {
      input_tokens: 20, cache_read_input_tokens: 30, cache_creation_input_tokens: 50, output_tokens,
    },
  } }
}

test('missing usage sources yield empty periods and no invented rates or allowances', async t => {
  const { read } = fixture(t)
  const first = read(now)
  assert.equal(read(now), first)
  const report = await first
  assert.equal(report.at, now)
  assert.deepEqual(report.periods, { hour: [], day: [], week: [], month: [] })
  assert.deepEqual(report.allowances, [])
})

test('Codex counts one response per ID across files, ignoring inherited history and summary echoes', async t => {
  const { file, read } = fixture(t)
  writeFileSync(file('codex'), jsonl(
    { type: 'session_meta', payload: { id: 'child', model_provider: 'openai', subagent_history_start_ordinal: 20 } },
    { type: 'session_meta', payload: { id: 'parent', model_provider: 'ollama' } },
    { ...response('inherited'), ordinal: 15 },
    { ...response('foreign'), payload: { ...response('foreign').payload, thread_id: 'parent' } },
    response('one'), summary(130), response('one'), response('two'), summary(260),
  ))
  writeFileSync(file('codex', 'copy.jsonl'), jsonl(response('two'), response('one')))
  const { periods } = await read(now)
  assert.equal(periods.hour.length, 1)
  const [row] = periods.hour
  assert.equal(row.records, 2)
  assert.equal(row.local, false)
  assert.equal(total(row), 260)
  assert.deepEqual(row.unpriced, { input: 200, cached: 20, written: 0, output: 60, reasoning: 40 })
  assert.deepEqual(price(row), { amount: undefined, complete: false, estimated: false })
  assert.deepEqual(remaining(row, { budget: 1, limit: 300 }), { tokens: 40, usd: undefined })
})

test('numeric response IDs deduplicate across files while unrelated offset-only records stay separate', async t => {
  const { file, read } = fixture(t)
  for (const name of ['first.jsonl', 'second.jsonl'])
    writeFileSync(file('codex', name), jsonl(response('1234'), response('')))
  const [row] = (await read(now)).periods.hour
  assert.equal(row.records, 3)
  assert.equal(total(row), 390)
})

test('legacy summaries count each cumulative checkpoint once per session with the local model', async t => {
  const { file, read } = fixture(t)
  for (const id of ['a', 'b']) {
    writeFileSync(file('codex', id + '.jsonl'), jsonl(
      { type: 'session_meta', payload: { id, model_provider: 'ollama' } },
      { type: 'turn_context', timestamp: stamp(), payload: { model: 'test-local:7b' } },
      summary(12), summary(12), summary(24),
    ))
  }
  const [row] = (await read(now)).periods.hour
  assert.equal(row.model, 'test-local:7b')
  assert.equal(row.records, 4)
  assert.equal(row.cached, 28)
  assert.equal(total(row), 48)
  assert.deepEqual(price(row), { amount: 0, complete: true, estimated: false })
})

test('Codex primary and secondary windows use newest snapshots and normalize epoch units', async t => {
  const { file, read } = fixture(t)
  const hourEnd = now + hour
  const weekEnd = now + 24 * hour
  const rate = (at: number, used: number) => ({
    type: 'event_msg', timestamp: stamp(at), payload: { type: 'token_count', rate_limits: {
      limit_id: 'codex', plan_type: 'pro', credits: { balance: '13.25' }, spend_control_reached: true,
      primary: { window_minutes: 300, used_percent: used, resets_at: hourEnd / 1000 },
      secondary: { window_minutes: 10080, used_percent: 103, resets_at: weekEnd },
    } },
  })
  writeFileSync(file('codex'), jsonl(rate(now, 32.5), rate(now - hour, 55), rate(now + hour, 88)))
  writeFileSync(file('codex', 'older.jsonl'), jsonl(rate(now - 1000, 66)))
  const { allowances, periods } = await read(now)
  assert.equal(periods.hour.length, 0)
  assert.equal(allowances.length, 2)
  const short = allowances.find(p => p.minutes === 300)
  assert.ok(short)
  assert.equal(short.pool, 'Codex')
  assert.equal(short.at, now)
  assert.equal(short.plan, 'pro')
  assert.equal(short.blocked, true)
  assert.equal(short.credits, 13.25)
  assert.equal(short.remaining, 67.5)
  assert.equal(short.reset, hourEnd)
  const weekly = allowances.find(p => p.minutes === 10080)
  assert.equal(weekly?.remaining, 0)
  assert.equal(weekly?.reset, weekEnd)
})

test('active JSONL is incremental, retries a split line, skips large content and handles file truncation', async t => {
  const { file, read } = fixture(t)
  const path = file('codex')
  const split = jsonl(response('second'))
  writeFileSync(path, jsonl(response('first')) + split.slice(0, 80))
  assert.equal((await read(now)).periods.hour[0].records, 1)
  assert.equal((await read(now)).periods.hour[0].records, 1)
  appendFileSync(path, split.slice(80) + '{broken}\n' +
    jsonl({ type: 'response_item', payload: { content: 'x'.repeat(1800000) } }, response('third')))
  assert.equal((await read(now)).periods.hour[0].records, 3)
  assert.equal((await read(now)).periods.hour[0].records, 3)
  writeFileSync(path, jsonl(response('replaced', now, 200)))
  assert.equal(total((await read(now)).periods.hour[0]), 230)
  rmSync(path)
  assert.deepEqual((await read(now)).periods.month, [])
})

test('rolling windows honor exact hour, day, week and month boundaries and ignore future data', async t => {
  const { file, read } = fixture(t)
  writeFileSync(file('codex'), jsonl(...[1, 24, 168, 720, 721, -1].map(n => response('event-' + n, now - n * hour))))
  const { periods } = await read(now)
  assert.deepEqual([periods.hour, periods.day, periods.week, periods.month].map(rows => rows[0].records), [1, 2, 3, 4])
  assert.deepEqual((await read(now + 1)).periods.hour, [])
})

test('Claude streaming updates keep the latest usage across files independent of traversal order', async t => {
  const { read, file } = fixture(t)
  writeFileSync(file('claude', 'a.jsonl'), jsonl(assistant('shared', now - 1000, 2), assistant('other', now, 40)))
  writeFileSync(file('claude', 'z.jsonl'), jsonl(assistant('shared', now, 30), assistant('shared', now - 500, 3), assistant('other', now - 1000, 1)))
  const [row] = (await read(now)).periods.hour
  assert.equal(row.records, 2)
  assert.equal(row.output, 70)
  assert.equal(row.input, 200)
  assert.equal(row.cached, 60)
  assert.equal(row.written, 100)
})

test('reported charges, partial totals and optional estimates avoid charging cached tokens twice', async t => {
  const { read, file } = fixture(t)
  writeFileSync(file('claude'), jsonl(assistant('one', now - 1000, 5), assistant('one', now, 30, 0.2),
    assistant('two', now, 50), { ...assistant('ignore', now, 99), message: { model: '<synthetic>' } }))
  const [row] = (await read(now)).periods.hour
  assert.equal(row.priced, 1)
  assert.equal(row.records, 2)
  assert.equal(row.cost, 0.2)
  assert.deepEqual(row.unpriced, { input: 100, cached: 30, written: 50, output: 50, reasoning: 0 })
  const rates = { input: 10, output: 20, cached: 2, written: 12, budget: 1, limit: 400 }
  const partial = { ...rates, written: undefined }
  assert.deepEqual(price(row, partial), { amount: 0.2, complete: false, estimated: false })
  assert.deepEqual(remaining(row, partial), { tokens: 120, usd: undefined })
  const expected = 0.2 + (20 * 10 + 30 * 2 + 50 * 12 + 50 * 20) / 1e6
  assert.deepEqual(price(row, rates), { amount: expected, complete: true, estimated: true })
  assert.deepEqual(remaining(row, rates), { tokens: 120, usd: 1 - expected })
  assert.notEqual(keyOf(row), keyOf({ ...row, local: true }))
  assert.notEqual(keyOf(row), keyOf({ ...row, harness: 'Codex' }))
})

const openTokens = { input: 20, output: 10, reasoning: 4, cache: { read: 30, write: 50 } }
const openExpected = { input: 100, cached: 30, written: 50, output: 14, reasoning: 4 }
test('ephemeral harness and Ollama counters normalize provider-specific input and output', () => {
  const codex = jsonl({ type: 'item.completed', text: 'private' },
    { type: 'turn.completed', usage: response('one').payload.usage })
  const claude = JSON.stringify({ result: 'private', usage: assistant('one', now, 10).message.usage })
  const open = jsonl({ type: 'text', part: { text: 'private' } }, { type: 'step_finish', part: { tokens: openTokens } })
  assert.deepEqual(harnessTokens('Codex', codex), [{ input: 100, cached: 10, written: 0, output: 30, reasoning: 20 }])
  assert.deepEqual(harnessTokens('Claude Code', claude), [{ ...openExpected, output: 10, reasoning: 0 }])
  assert.deepEqual(harnessTokens('OpenCode', open), [openExpected])
  assert.deepEqual(tokenFields('ollama', { prompt_eval_count: 43, eval_count: 17 }), { ...empty, input: 43, output: 17 })
  const capped = tokenFields('codex', { input_tokens: 10, output_tokens: 3, cached_input_tokens: 9,
    cache_write_input_tokens: 4, reasoning_output_tokens: 10 })
  assert.deepEqual(capped, { input: 10, cached: 9, written: 1, output: 3, reasoning: 3 })
  assert.deepEqual(tokenFields('open', { input: -1, output: 1.5, reasoning: Infinity, cache: { read: '1' } }), empty)
})

test('office metrics write only counters, keep local and hosted calls separate and omit empty records', async t => {
  const { root, paths } = fixture(t)
  const previous = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = root
  try {
    const dir = usageDirectory()
    const tokens = { ...openExpected, prompt: 'private input', file: 'private file', rawResponse: 'private output' }
    logUsage('Codex', 'gpt-test', true, tokens)
    logUsage('Codex', 'gpt-test', false, tokens)
    logUsage('Ollama', 'local', true, empty)
    const raw = readdirSync(dir).map(name => readFileSync(join(dir, name), 'utf8')).join('')
    assert.doesNotMatch(raw, /private|rawResponse|prompt/)
    assert.equal(raw.trim().split('\n').length, 2)
    const rows = (await usageReader(paths, dir)()).periods.hour
    assert.equal(rows.length, 2)
    const local = rows.find(r => r.local)
    const cloud = rows.find(r => !r.local)
    assert.ok(local && cloud)
    assert.equal(total(local), 114)
    assert.equal(price(local).amount, 0)
    assert.equal(price(cloud).amount, undefined)
    assert.deepEqual(cloud.unpriced, openExpected)
  } finally {
    if (previous === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = previous
  }
})

test('reports exclude private paths, model credentials, transcript content, IDs and malformed rate data', async t => {
  const { read, file } = fixture(t)
  for (const name of ['sk-private', 'tools/ghp_private', 'github_pat_private', 'private secret', '../private', 'C:\\private'])
    assert.equal(safeModel(name), 'Unknown')
  const event = response('private-id')
  writeFileSync(file('codex'), jsonl(
    { type: 'session_meta', payload: { id: 'private-session', cwd: 'private-dir' } },
    { ...event, payload: { ...event.payload, model: 'sk-private', text: 'private content' } },
    { type: 'event_msg', timestamp: stamp(), payload: { type: 'token_count', rate_limits: {
      limit_id: 'sk-private', plan_type: 'private plan', credits: { balance: 'private balance' },
      primary: { window_minutes: 300, resets_at: (now + hour) / 1000, used_percent: 0 },
      secondary: { used_percent: -1, resets_at: null },
    } } },
  ))
  writeFileSync(file('office'), jsonl({ at: now, harness: 'private program', model: 'secret', input: 300 }))
  const report = await read(now)
  assert.doesNotMatch(JSON.stringify(report), /private|secret|sk-|\\.jsonl/i)
  assert.equal(report.periods.hour.length, 1)
  assert.equal(report.periods.hour[0].model, 'Unknown')
  assert.equal(report.allowances.length, 1)
  assert.equal(report.allowances[0].remaining, 100)
  assert.equal(report.allowances[0].credits, undefined)
})

test('OpenCode classic counts only assistant messages with separate cache and reasoning counts', async t => {
  const { read, paths } = fixture(t)
  const db = new DatabaseSync(paths.opencode)
  try {
    db.exec('CREATE TABLE message (data TEXT, time_created INTEGER)')
    const insert = db.prepare('INSERT INTO message VALUES (?,?)')
    const cloud = { role: 'assistant', modelID: 'sample', providerID: 'openai', cost: 0.17, tokens: openTokens }
    insert.run(JSON.stringify(cloud), now)
    insert.run(JSON.stringify({ ...cloud, role: 'user' }), now)
    insert.run(JSON.stringify({ ...cloud, providerID: 'ollama' }), now)
    insert.run(JSON.stringify(cloud), now - 721 * hour)
  } finally { db.close() }
  const { periods } = await read(now)
  const cloud = periods.hour.find(r => !r.local)
  const local = periods.hour.find(r => r.local)
  assert.ok(cloud && local)
  assert.equal(periods.month.length, 2)
  assert.equal(total(cloud), 114)
  assert.equal(cloud.cached, 30)
  assert.equal(cloud.written, 50)
  assert.equal(cloud.reasoning, 4)
  assert.deepEqual(price(cloud), { amount: 0.17, complete: true, estimated: false })
  assert.equal(price(local).amount, 0)
})

test('OpenCode v2 attributes a whole session to its creation window without adding classic messages', async t => {
  const { read, paths } = fixture(t)
  const db = new DatabaseSync(paths.opencode)
  try {
    db.exec('CREATE TABLE session_v2 (model, cost, time_created, time_updated, tokens_input, tokens_output, ' +
      'tokens_reasoning, tokens_cache_read, tokens_cache_write); CREATE TABLE message(data,time_created)')
    db.prepare('INSERT INTO session_v2 VALUES(?,?,?,?,?,?,?,?,?)')
      .run(JSON.stringify({ providerID: 'openai', id: 'sample' }), 0.83, now - 2 * hour, now, 20, 10, 4, 30, 50)
    db.prepare('INSERT INTO message VALUES(?,?)').run(JSON.stringify({
      role: 'assistant', modelID: 'legacy', tokens: openTokens,
    }), now)
  } finally { db.close() }
  const { periods, notes } = await read(now)
  assert.deepEqual(periods.hour, [])
  assert.equal(periods.day.length, 1)
  assert.equal(periods.day[0].model, 'sample')
  assert.equal(total(periods.day[0]), 114)
  assert.equal(price(periods.day[0]).amount, 0.83)
  assert.match(notes.join(' '), /OpenCode v2/)
})

test('an incompatible OpenCode schema cannot suppress counters from other sources', async t => {
  const { file, paths, read } = fixture(t)
  new DatabaseSync(paths.opencode).close()
  writeFileSync(file('codex'), jsonl(response('one')))
  const report = await read(now)
  assert.equal(report.periods.hour[0].harness, 'Codex')
  assert.equal(total(report.periods.hour[0]), 130)
  assert.match(report.notes.join(' '), /OpenCode usage unavailable/)
  assert.doesNotMatch(report.notes.join(' '), /usage-test-|open\.db/)
})
