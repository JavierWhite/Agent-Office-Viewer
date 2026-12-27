import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import type { Run } from '../server/runner.ts'

const nova = 'office:nova'
const byte = 'office:byte'
const first = { path: 'shared.js', before: 'const n = 0', after: 'const n = 1' }
const second = { path: 'shared.js', before: first.after, after: 'const n = 2' }
const notes = { path: 'design.md', before: null, after: 'Only Nova edited this.' }
const spec = { path: 'spec.md', before: null, after: 'Only Byte edited this.' }
function fixture(t: TestContext, fail = false) {
  const root = mkdtempSync(join(tmpdir(), 'office-screen-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'project'),
    directory = join(root, 'history')
  mkdirSync(path)
  writeFileSync(join(path, first.path), first.before)
  writeFileSync(join(path, 'unrelated.md'), 'Unrelated source')
  const plan = (...names: string[]) =>
    JSON.stringify({ assignments: names.map((name) => ({ name, brief: 'Update shared.js' })) })
  const replies = [
    plan('Forge'),
    plan('Nova', 'Byte'),
    'Question',
    'Tip',
    JSON.stringify({ summary: 'First pass', edits: [first, { ...notes, before: '' }] }),
    'Question',
    'Tip',
    JSON.stringify({ summary: 'Second pass', edits: [second, { ...spec, before: '' }] }),
    'Ready',
  ]
  const run: Run = async () => {
    if (fail && replies.length === 4) throw new Error('runner failure')
    return replies.shift()!
  }
  const reopen = () => new Dispatch(directory, run)
  const desk = reopen()
  const start = () => desk.start('Private synthetic request', ['office:forge'], false, { path, test: 'none' })
  return { desk, reopen, start, directory }
}

test('an agent screen exposes only that worker’s own transition during work and review', async (t) => {
  const { desk, start, directory } = fixture(t)
  const live: unknown[] = []
  desk.subscribe(() => {
    const m = desk.missions[0]
    if (m.status === 'running' && m.events.at(-1)?.path === 'shared.js') {
      live.push([desk.screen(m.id, nova), desk.screen(m.id, byte)])
    }
  })
  const m = await start()
  assert.equal(m.status, 'review')
  assert.deepEqual(live, [
    [{ files: [first] }, { files: [] }],
    [{ files: [first, notes] }, { files: [second] }],
  ])
  const view = desk.screen(m.id, nova)
  assert.deepEqual(view, { files: [first, notes] })
  view.files[0].after = 'Modified by caller'
  assert.deepEqual(desk.screen(m.id, nova), { files: [first, notes] })
  assert.deepEqual(desk.screen(m.id, byte), { files: [second, spec] })
  assert.deepEqual(desk.screen(m.id, 'office:forge'), { files: [] })
  assert.deepEqual(desk.screen('wrong-task', nova), { files: [] })
  assert.equal(desk.screen(m.id, nova, true).root, desk.review(m.id).path)
  assert.deepEqual(desk.screen(m.id, 'unknown', true), { files: [] })
  assert.doesNotMatch(readFileSync(join(directory, 'history.json'), 'utf8'), /const n =|Only Nova|Only Byte/)
})

test('restored reviews include only unambiguous single-author files', async (t) => {
  const { start, reopen } = fixture(t)
  const { id } = await start()
  const restored = reopen()
  assert.deepEqual(restored.screen(id, nova), { files: [notes] })
  assert.deepEqual(restored.screen(id, byte), { files: [spec] })
  assert.deepEqual(restored.screen(id, 'office:atlas'), { files: [] })
  restored.decide(id, restored.review(id).token, 'reject')
  assert.deepEqual(restored.screen(id, nova), { files: [] })
  assert.deepEqual(reopen().screen(id, byte), { files: [] })
})

test('legacy paths without explicit authors or assigned workers are never guessed from event text', async (t) => {
  const { start, reopen, directory } = fixture(t)
  const mission = await start()
  mission.events = mission.events.filter((e) => !(e.kind === 'assign' && e.to === byte))
  for (const e of mission.events) if (e.path === notes.path) delete e.path
  writeFileSync(join(directory, 'history.json'), JSON.stringify([mission]))
  const restored = reopen()
  assert.equal(restored.review(mission.id).files.length, 3)
  assert.deepEqual(restored.screen(mission.id, nova), { files: [] })
  assert.deepEqual(restored.screen(mission.id, byte), { files: [] })
})

test('project screen API returns no approval token, other worker files, or earlier task data', async (t) => {
  const { start, desk } = fixture(t)
  const { id } = await start()
  const api = createApi(
    () => desk,
    async () => undefined,
  )
  const server = createServer((req, res) => void api(req, res, () => res.writeHead(404).end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  const screen = (agent?: string, mission = id, from = origin) =>
    fetch(origin + '/api/project', {
      method: 'POST',
      headers: { origin: from, 'Content-Type': 'application/json', 'X-Agent-Office': '1' },
      body: JSON.stringify({ action: 'screen', id: mission, agent }),
    })
  assert.equal((await screen()).status, 400)
  assert.equal((await screen(nova, id, 'https://example.invalid')).status, 403)
  assert.deepEqual(await (await screen(nova)).json(), { files: [first, notes] })
  assert.deepEqual(await (await screen('unknown')).json(), { files: [] })
  assert.deepEqual(await (await screen(byte, 'other')).json(), { files: [] })
  desk.decide(id, desk.review(id).token, 'apply')
  assert.deepEqual(await (await screen(byte)).json(), { files: [] })
})

for (const status of ['cancelled', 'failed']) {
  test('screens clear on ' + status + ' work', async (t) => {
    const { start, desk } = fixture(t, status === 'failed')
    let sawEdit = false
    desk.subscribe(() => {
      const m = desk.missions[0]
      if (sawEdit || !desk.screen(m.id, nova).files.length) return
      sawEdit = true
      if (status === 'cancelled') desk.cancel(m.id)
    })
    const m = await start()
    assert.equal(sawEdit, true)
    assert.equal(m.status, status)
    assert.deepEqual(desk.screen(m.id, nova), { files: [] })
  })
}
