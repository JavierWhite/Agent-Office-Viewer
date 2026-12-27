import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import { OfficeSessions } from '../server/officeSession.ts'
import { sourcePaths } from '../server/paths.ts'
import { usageReader } from '../server/usage.ts'
import { logUsage, usageDirectory, usageScope } from '../server/usageEvents.ts'
import { sessionDefaults } from '../src/types/sessionOptions.ts'
import type { Mission } from '../src/types/atlas.ts'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'session-choices-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const folder = join(root, 'office')
  const history = join(folder, 'history.json')
  const prefs = join(folder, 'session-options.json')
  const open = () => {
    const choices = new OfficeSessions(folder)
    const desk = new Dispatch(folder, async () => 'malformed', !choices.state.history)
    choices.attach(desk)
    return { desk, choices }
  }
  return { root, folder, history, prefs, open }
}

async function localApi(t: TestContext, desk: Dispatch, probe = async (): Promise<string | undefined> => undefined) {
  const api = createApi(() => desk, probe)
  const server = createServer((req, res) => void api(req, res, () => res.writeHead(404).end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close(); api.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  return (route: string, data?: unknown, from = origin) => fetch(origin + '/api/' + route, {
    headers: { origin: from, 'X-Agent-Office': '1', 'Content-Type': 'application/json' },
    method: data ? 'POST' : 'GET', body: JSON.stringify(data),
  })
}

test('first launch is private, remembered choices survive restart, opting out restores the prompt', t => {
  const { open, prefs } = fixture(t)
  const { desk, choices } = open()
  assert.equal(choices.state.history, false)
  assert.equal(choices.state.metrics, false)
  assert.equal(choices.state.remember, false)
  assert.equal(choices.state.efficientLeads, true)
  choices.update(desk, { ...sessionDefaults, history: true })
  assert.equal(existsSync(prefs), false)
  assert.equal(open().choices.state.history, false)
  const remember = { ...sessionDefaults, metrics: true, remember: true, efficientLeads: false }
  choices.update(desk, remember)
  assert.deepEqual(JSON.parse(readFileSync(prefs, 'utf8')), remember)
  const next = open()
  assert.equal(next.choices.scope.persist, true)
  assert.equal(next.choices.state.efficientLeads, false)
  next.choices.update(next.desk, { ...sessionDefaults, history: true })
  assert.equal(open().choices.state.remember, false)
  writeFileSync(prefs, '{"metrics":true,"remember":true}')
  assert.equal(open().choices.scope.persist, false)
})

test('private and opted-in reports, retry and archive stay distinct across launches', async t => {
  const { open, history } = fixture(t)
  const { desk, choices } = open()
  const window = randomUUID()
  choices.open(desk, window)
  const first = await desk.start('Private synthetic work')
  assert.equal(existsSync(history), false)
  choices.open(desk, window)
  assert.equal(desk.missions[0].id, first.id)
  choices.update(desk, { ...sessionDefaults, history: true })
  assert.equal(desk.missions.length, 0)
  const second = await desk.start('Durable synthetic work')
  desk.changeHistory({ action: 'clear', ids: [second.id] })
  const saved = readFileSync(history, 'utf8')
  assert.ok(saved.includes(second.id) && !saved.includes(first.id))
  choices.update(desk, { ...sessionDefaults, metrics: true })
  assert.equal(desk.missions[0].id, first.id)
  assert.equal(desk.archived.length, 0)
  assert.equal(desk.retryableTask, undefined)
  const leave = choices.subscribe()
  choices.open(desk, randomUUID())
  assert.equal(desk.missions[0].id, first.id)
  leave()
  choices.open(desk, randomUUID())
  assert.equal(desk.missions.length, 0)
  assert.equal(choices.state.metrics, false)
  const restored = open()
  assert.equal(restored.desk.archived.length, 0)
  restored.choices.update(restored.desk, { ...sessionDefaults, history: true })
  assert.equal(restored.desk.archived[0].id, second.id)
  assert.equal(readFileSync(history, 'utf8'), saved)
})

test('corrupt history does not overwrite user data or prevent private work', async t => {
  const { open, history, prefs } = fixture(t)
  const { desk, choices } = open()
  choices.update(desk, { ...sessionDefaults, history: true, remember: true })
  writeFileSync(history, 'malformed')
  const resumed = open()
  assert.equal(resumed.choices.state.history, false)
  assert.ok(resumed.choices.state.warning)
  assert.throws(() => resumed.choices.update(resumed.desk, { ...sessionDefaults, history: true }), /unreadable/)
  await resumed.desk.start('Private test')
  assert.equal(readFileSync(history, 'utf8'), 'malformed')
  assert.equal(JSON.parse(readFileSync(prefs, 'utf8')).remember, true)
})

test('session-only counters are never appended or backfilled and external allowances are independent', async t => {
  const { root, open } = fixture(t)
  const prev = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = root
  t.after(() => {
    if (prev === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = prev
  })
  const { desk, choices } = open()
  const paths = sourcePaths({ AGENT_OFFICE_DIR: join(root, 'custom'), OPENCODE_DB: join(root, 'missing.db') }, root)
  const count = async () => (await usageReader(paths, usageDirectory(), choices.scope)()).periods.hour.map(row => row.input)
  const emit = (input: number) => usageScope.run(choices.scope, async () => {
    await Promise.resolve()
    logUsage('Codex', 'local', true, { input, output: 1, cached: 0, written: 0, reasoning: 0 })
  })
  await emit(55)
  assert.equal(existsSync(usageDirectory()), false)
  assert.deepEqual(await count(), [55])
  choices.update(desk, { ...sessionDefaults, metrics: true })
  assert.deepEqual(await count(), [])
  await emit(33)
  assert.deepEqual(await count(), [33])
  choices.update(desk, { ...sessionDefaults })
  assert.deepEqual(await count(), [55])
  choices.open(desk, randomUUID())
  assert.deepEqual(await count(), [])
})

test('recovered proposals block conflicting activity and only expose the pending task, then return to private mode', async t => {
  const { folder, history } = fixture(t)
  mkdirSync(folder)
  const id = randomUUID()
  const current: Mission = { id, title: 'Review fixture', status: 'review', started: 4, events: [],
    project: { name: 'widget', count: 1, test: 'none' } }
  writeFileSync(history, JSON.stringify([current, { ...current, id: randomUUID(), status: 'done', title: 'Hidden' }]))
  writeFileSync(join(folder, id + '.proposal.json'), JSON.stringify({ token: 'synthetic-review', path: folder, files: [] }))
  const desk = new Dispatch(folder, async () => 'malformed', true)
  const request = await localApi(t, desk)
  const info = await (await request('atlas')).json()
  assert.equal(info.session.history, false)
  assert.equal(info.missions.length, 1)
  assert.equal(info.missions[0].id, id)
  assert.equal((await request('session', sessionDefaults)).status, 200)
  assert.equal((await request('session', { ...sessionDefaults, metrics: true })).status, 409)
  assert.equal((await request('atlas', { chat: { agent: 'office:forge', message: 'Wait' } })).status, 409)
  assert.equal((await request('project', { action: 'reject', id, token: 'synthetic-review' })).status, 200)
  const saved = readFileSync(history, 'utf8')
  assert.ok(saved.includes('rejected'))
  assert.deepEqual(desk.missions, [])
  await desk.start('Private work')
  assert.equal(readFileSync(history, 'utf8'), saved)
})

test('session API rejects wrong origins, unknown options, stale writes and consent changes during a probe', async t => {
  const desk = new Dispatch(undefined, async () => 'malformed')
  function deferred() {
    let resolve!: () => void
    const promise = new Promise<void>(done => { resolve = done })
    return { promise, resolve }
  }
  const started = deferred(), finish = deferred()
  const request = await localApi(t, desk, async () => { started.resolve(); await finish.promise; return undefined })
  assert.equal((await request('session', sessionDefaults, 'https://example.invalid')).status, 403)
  assert.equal((await request('session', { ...sessionDefaults, extra: 1 })).status, 409)
  assert.equal((await request('session', { ...sessionDefaults, metrics: '1' })).status, 409)
  assert.equal((await request('session', { action: 'open', window: 'invalid' })).status, 409)
  const state = await (await request('session', { action: 'open', window: randomUUID() })).json()
  const pending = request('atlas', { task: 'Unapproved session change' })
  await started.promise
  const update = { ...sessionDefaults, metrics: true, revision: state.revision }
  assert.equal((await request('session', update)).status, 200)
  assert.equal((await request('session', update)).status, 409)
  finish.resolve()
  assert.equal((await pending).status, 409)
  assert.deepEqual(desk.missions, [])
})
