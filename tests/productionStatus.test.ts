import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { productionStatus } from '../server/production.ts'

const now = 1_800_000_000_000
const steps = ['manifest', 'lint', 'types', 'tests', 'continuity', 'build', 'browser']
const success = {
  id: '4a1b056f-9434-4622-ae47-b2cd873c165c', revision: 'ac'.repeat(20),
  state: 'passed', updatedAt: now, steps: steps.map(name => ({ name, state: 'passed', updatedAt: now })),
}
async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'office-qa-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return async (run?: unknown, age = 0) => {
    if (run !== undefined) await writeFile(join(dir, 'run.json'), typeof run === 'string' ? run : JSON.stringify(run))
    return productionStatus(dir, now + age)
  }
}

test('missing, unreadable and contradictory run data never report a passing check', async t => {
  const status = await fixture(t)
  for (const bad of [
    undefined, '{', {}, { ...success, id: 'private fixture' }, { ...success, revision: 'no revision' },
    { ...success, state: 'unknown' }, { ...success, updatedAt: null },
    { ...success, steps: [] }, { ...success, steps: success.steps.slice(0, -1) },
    { ...success, steps: steps.map(() => success.steps[0]) },
    { ...success, steps: success.steps.map(s => s.name === 'tests' ? { ...s, state: 'failed' } : s) },
  ]) {
    const result = await status(bad)
    assert.equal(result.source, 'local')
    assert.equal(result.pr, null)
    assert.equal(result.run, null, 'untrusted status ' + JSON.stringify(bad))
  }
})

test('the public snapshot exposes only check metadata and never copies raw output or a fabricated PR', async t => {
  const status = await fixture(t)
  const result = await status({
    ...success, log: 'private fixture', credentials: 'private fixture', pr: { number: 10, state: 'merged' },
    steps: success.steps.map(s => ({ ...s, arguments: 'private fixture', transcript: 'private fixture' })),
  })
  assert.deepEqual(result, { source: 'local', run: success, pr: null })
})

test('a lost heartbeat becomes stale while confirmed terminal states remain explicit', async t => {
  const status = await fixture(t)
  for (const state of ['running', 'failed', 'cancelled', 'passed']) {
    const run = {
      ...success, state, steps: success.steps.map(s => s.name === 'browser' ? { ...s, state } : s),
    }
    assert.equal((await status(run)).run?.state, state)
    assert.equal((await status(run, 90_001)).run?.state, state === 'running' ? 'stale' : state)
  }
})

async function localApi(t: TestContext) {
  const api = createApi(() => assert.fail('unnecessary office initialization'), () => assert.fail('model probe'))
  const server = createServer((req, res) => void api(req, res, () => res.writeHead(404).end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return 'http://127.0.0.1:' + address.port
}

test('production is a local, same-origin, read-only API that never invokes a model', async t => {
  const origin = await localApi(t)
  const url = origin + '/api/production'
  const headers = { origin, 'X-Agent-Office': '1' }
  assert.equal((await fetch(url)).status, 403)
  assert.equal((await fetch(url, { headers: { ...headers, origin: 'https://example.invalid' } })).status, 403)
  assert.equal((await fetch(url, { headers, method: 'POST' })).status, 405)
  const response = await fetch(url, { headers })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const data = await response.json()
  assert.deepEqual(Object.keys(data).sort(), ['pr', 'run', 'source'])
  assert.equal(data.source, 'local')
})

test('the character endpoint reflects real additions and removals in a disposable registry', async t => {
  const origin = await localApi(t)
  const url = origin + '/api/characters'
  const headers = { origin, 'X-Agent-Office': '1' }
  const dir = await mkdtemp(join(tmpdir(), 'office-qa-characters-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const manifest = join(dir, 'src', 'data')
  await mkdir(manifest, { recursive: true })
  const record = {
    id: 'office:mine', kind: 'character', status: 'in progress', name: 'Mine', owner: 'Art', updatedAt: now,
    portrait: { path: 'src/assets/test.png', slot: null }, blend: 'art/Cast/test.blend', glb: 'art/Cast/test.glb',
    transcript: 'private-fixture',
  }
  const archived = { ...record, id: 'office:old', status: 'archived' }
  const example = { ...record, id: 'office:sample', kind: 'example' }
  async function replace(characters: unknown[]) {
    await writeFile(join(manifest, 'registry.json'), JSON.stringify({ schema: 1, characters }))
    return fetch(url, { headers })
  }
  // Node runs this test file in an isolated process. Only its temporary folder
  // is changed, so the development server and real manifest stay untouched.
  const cwd = process.cwd()
  try {
    process.chdir(dir)
    assert.equal((await fetch(url)).status, 403)
    assert.equal((await fetch(url, { headers, method: 'POST' })).status, 405)
    assert.equal((await fetch(url, { headers })).status, 503)
    for (const [rows, registered, count] of [
      [[], 0, 0], [[record, example], 1, 1], [[archived, record], 1, 2], [[archived], 0, 1], [[], 0, 0],
    ] as const) {
      const response = await replace([...rows])
      assert.equal(response.status, 200)
      const body = await response.json()
      assert.equal(body.totals.registered, registered)
      assert.equal(body.rows.length, count)
      assert.doesNotMatch(JSON.stringify(body), /private-fixture|office:sample/)
    }
    assert.equal((await replace([record, { ...record }])).status, 503)
    assert.equal((await replace([{ ...record, glb: '../outside.glb' }])).status, 503)
    const packaged = { ...record, blend: 'art/Office/v028/scenes/mine.blend', glb: 'art/Office/v028/models/mine.glb' }
    assert.equal((await replace([packaged])).status, 200)
    assert.equal((await replace([{ ...packaged, id: 'office:other' }])).status, 503)
    assert.equal((await replace([{ ...packaged, glb: 'art/Office/v028/models/other.glb' }])).status, 503)
    const native = { blend: 'art/Office/v028/pilot33/scenes/mine.blend', glb: 'art/Office/v028/pilot33/models/mine.glb' }
    const promoted = { ...record, status: 'approved', candidate: record, native }
    const current = (await (await replace([promoted])).json()).rows[0]
    assert.deepEqual([current.blend, current.glb, current.candidate], [native.blend, native.glb, false])
    assert.equal((await replace([{ ...promoted, id: 'office:other' }])).status, 503)
    assert.equal((await replace([{ ...promoted, native: { ...native, blend: '../outside.blend' } }])).status, 503)
    for (const slot of [-1, 1.25, 24, '1']) {
      assert.equal((await replace([{ ...record, portrait: { ...record.portrait, slot } }])).status, 503)
    }
    for (const updatedAt of [8_640_000_000_000_001, now + 0.5, '2026-01-01'])
      assert.equal((await replace([{ ...record, updatedAt }])).status, 503)
  } finally {
    process.chdir(cwd)
  }
})
