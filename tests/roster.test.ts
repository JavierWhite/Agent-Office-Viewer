import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import { replaceSnapshot } from '../server/roster.ts'
import { configureCrew, crew, defaults, member } from '../src/data/crew.ts'
import type { OfficeState } from '../src/types/atlas.ts'

const artist = { action: 'add', name: 'Mira', role: 'Lighting artist', lead: 'office:pixel', harness: 'Codex' }
const clear = () => configureCrew({ additions: [], removed: [] })

test('snapshot replacement retries only transient Windows locks and reports real errors', () => {
  let attempts = 0
  const locked = Object.assign(new Error('locked'), { code: 'EPERM' })
  const commit = () => replaceSnapshot('temporary', 'saved', () => {
    if (!attempts++) throw locked
  })
  if (process.platform === 'win32') commit()
  else assert.throws(commit, locked)
  assert.equal(attempts, process.platform === 'win32' ? 2 : 1)
  let permanent = 0
  assert.throws(() => replaceSnapshot('temporary', 'saved', () => {
    permanent++
    throw Object.assign(new Error('missing'), { code: 'ENOENT' })
  }), /missing/)
  assert.equal(permanent, 1)
})

test('local Settings API persists a new specialist, delegates to that identity and preserves archived credits', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'office-team-'))
  t.after(() => {
    clear()
    rmSync(directory, { recursive: true, force: true })
  })
  const calls: string[] = []
  const plan = (name: string) => JSON.stringify({ assignments: [{ name, brief: 'Check the key light.' }] })
  const steps = [plan('Pixel'), plan('Mira'), 'Too bright?', 'Try a softbox.', 'Use a wide key.', 'Ready.']
  const office = new Dispatch(directory, async (tool) => {
    calls.push(tool)
    return steps.shift()!
  })
  const api = createApi(() => office, async () => undefined)
  const server = createServer((req, res) => void api(req, res, () => res.end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  const headers = { origin, 'X-Agent-Office': '1', 'Content-Type': 'application/json' }
  const post = (roster: unknown) => fetch(origin + '/api/atlas', {
    method: 'POST', headers, body: JSON.stringify({ roster }),
  })
  const consent = await fetch(origin + '/api/session', {
    method: 'POST', headers, body: JSON.stringify({ history: true, metrics: false, remember: false, efficientLeads: false }),
  })
  assert.equal(consent.status, 200)
  assert.equal((await post(artist)).status, 200)
  assert.equal((await post(artist)).status, 409)
  const state: OfficeState = await (await fetch(origin + '/api/atlas', { headers })).json()
  const id = state.roster!.additions[0].id
  assert.equal(state.agents?.length, defaults.length + 1)
  assert.ok(state.agents?.every((a) => !a.voice && a.status === 'idle'))
  assert.equal(state.agents?.find((a) => a.id === id)?.name, 'Mira')
  assert.equal(crew.length, defaults.length + 1)
  assert.equal(member(id)?.department, 'Art')
  const task = office.start('Improve the lighting', [artist.lead])
  assert.throws(() => office.changeRoster({ action: 'remove', id }), /Finish/)
  const finished = await task
  assert.equal(finished.status, 'done')
  assert.equal(calls[2], 'Codex')
  assert.equal(calls[4], 'Codex')
  assert.ok(finished.events.some((e) => e.kind === 'assign' && e.by === artist.lead && e.to === id))
  assert.match(finished.events.at(-1)!.text, /Mira submitted “Use a wide key.”/)
  const move = (action: string, originHeader = origin) => fetch(origin + '/api/atlas', {
    method: 'POST', headers: { ...headers, origin: originHeader },
    body: JSON.stringify({ history: { action, ids: [finished.id] } }),
  })
  assert.equal((await move('clear', 'https://other.example')).status, 403)
  assert.equal((await move('clear')).status, 200)
  assert.equal(office.missions.length, 0)
  assert.equal(office.archived[0].id, finished.id)
  assert.equal((await move('restore')).status, 200)
  assert.equal((await post({ action: 'remove', id })).status, 200)
  const restored = new Dispatch(directory)
  assert.ok(!crew.some((a) => a.id === id))
  const work = restored.missions[0].events.find((e) => e.kind === 'work')!
  assert.equal(member(work.by)?.name, artist.name)
  restored.changeRoster({ action: 'restore', id })
  assert.ok(crew.some((a) => a.id === id && a.name === artist.name))
})

test('guardrails keep a working management chain and reject invalid roster input', (t) => {
  t.after(clear)
  const office = new Dispatch()
  for (const patch of [{ name: 'luna' }, { name: '.*' }, { role: 'invalid\nrole' }, { lead: 'office:atlas' }, { harness: 'unknown' }])
    assert.throws(() => office.changeRoster({ ...artist, ...patch }))
  const remove = (id: string) => office.changeRoster({ action: 'remove', id })
  assert.throws(() => remove('office:atlas'))
  assert.throws(() => remove('office:pixel'))
  remove('office:luna')
  remove('office:iris')
  assert.throws(() => remove('office:milo'), /replacement/)
  assert.ok(crew.some((a) => a.name === 'Milo'))
  office.missions = [{ id: 'one', title: 'One', events: [], status: 'review', started: 5 }]
  assert.throws(() => office.changeRoster(artist), /Finish/)
})
