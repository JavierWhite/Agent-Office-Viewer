import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setImmediate } from 'node:timers/promises'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { busiestEngine, SystemMonitor } from '../server/systemReport.ts'
import { OfficeSessions } from '../server/officeSession.ts'
import { Dispatch } from '../server/dispatch.ts'
import { createApi } from '../server/api.ts'
import { sessionDefaults } from '../src/types/sessionOptions.ts'
import { systemInterval, systemWindow } from '../src/types/systemReport.ts'

test('Windows per-process GPU counters are combined by engine and malformed rows stay unknown', () => {
  const key = '_luid_0x000_0xdef_phys_0_eng_'
  const header = '"date","pid_1' + key + '0_engtype_Compute","pid_2' + key + '0_engtype_Compute","pid_3' + key + '1_engtype_3D"'
  assert.equal(busiestEngine(header + '\r\n"x","18","4.3","11"'), 22.3)
  assert.equal(busiestEngine(header + '\n"x","55","55","0"'), 100)
  assert.equal(busiestEngine(header + '\n"x","0","0","0"'), 0)
  assert.equal(busiestEngine(header + '\n"x","4","5"'), null)
  assert.equal(busiestEngine('missing'), null)
})

test('permission gates sampling, windows share one timer, revocation cancels pending reads', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 10000 })
  let count = 0, finish: (n: number) => void = () => {}
  const monitor = new SystemMonitor(
    () => ({ total: ++count * 100, idle: count * 65, cores: 4, ram: 2 ** 30, free: 2 ** 29 }),
    signal => new Promise(resolve => {
      finish = resolve
      signal.addEventListener('abort', () => { finish(80) })
      if (count < 3) resolve(75)
    }),
  )
  t.after(() => monitor.setActive(false))
  monitor.setActive(false)
  t.mock.timers.tick(systemInterval)
  assert.equal(count, 0)
  monitor.setActive(true)
  monitor.setActive(true)
  await setImmediate()
  assert.equal(count, 1)
  assert.equal(monitor.report().samples[0].cpu, null)
  t.mock.timers.tick(systemInterval)
  await setImmediate()
  assert.deepEqual(monitor.report().samples.at(-1), { at: 20_000, cpu: 35, memory: 50, gpu: 75 })
  t.mock.timers.tick(systemInterval)
  monitor.setActive(false)
  finish(75)
  await setImmediate()
  t.mock.timers.tick(systemWindow)
  assert.equal(count, 3)
  assert.deepEqual(monitor.report(), { samples: [], memoryGiB: null })
})

test('system reports keep a bounded rolling window and handle missing GPU data', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1000 })
  const monitor = new SystemMonitor(
    () => ({ total: 0, idle: 0, cores: 0, ram: 0, free: 0 }), async () => null,
  )
  t.after(() => monitor.setActive(false))
  monitor.setActive(true)
  await setImmediate()
  for (let i = 0; i < 66; i++) {
    t.mock.timers.tick(systemInterval)
    await setImmediate()
  }
  const { samples } = monitor.report()
  assert.equal(samples.length, systemWindow / systemInterval)
  assert.ok(samples.every(s => s.gpu === null && s.cpu === null && s.memory === null))
})

test('existing preferences, multiple clients, revocation during a task and optional persistence', t => {
  const root = mkdtempSync(join(tmpdir(), 'office-permission-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'session-options.json'), JSON.stringify({
    remember: true, metrics: true, history: false, efficientLeads: true,
  }))
  const session = new OfficeSessions(root)
  assert.equal(session.state.metrics, true)
  assert.equal(session.state.system, false)
  const active: boolean[] = []
  t.mock.method(session.system, 'setActive', (value: boolean) => { active.push(value) })
  const desk = new Dispatch()
  const close1 = session.subscribe()
  const close2 = session.subscribe()
  const form = { ...sessionDefaults, remember: true, metrics: true }
  session.update(desk, { ...form, system: true, revision: 0 })
  assert.equal(new OfficeSessions(root).state.system, true)
  close1()
  assert.deepEqual(active, [false, false, true])
  t.mock.getter(desk, 'sessionLocked', () => true)
  const scope = session.scope
  session.update(desk, { ...form, revision: 1 })
  assert.equal(session.scope, scope)
  assert.equal(active.at(-1), false)
  assert.equal(new OfficeSessions(root).state.system, false)
  assert.throws(() => session.update(desk, { ...form, system: true, revision: 1 }), /another window/)
  close2()
})

test('revoking reporting takes effect immediately when saved choices cannot be replaced', t => {
  const root = mkdtempSync(join(tmpdir(), 'office-revoke-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const session = new OfficeSessions(root)
  const desk = new Dispatch()
  const active: boolean[] = []
  t.mock.method(session.system, 'setActive', (value: boolean) => { active.push(value) })
  let notifications = 0
  const close = session.subscribe(() => { notifications++ })
  const form = { ...sessionDefaults, remember: true }
  session.update(desk, { ...form, system: true, revision: 0 })
  const path = join(root, 'session-options.json')
  rmSync(path)
  mkdirSync(path)
  const revoked = session.update(desk, { ...form, revision: 1 })
  assert.equal(revoked.system, false)
  assert.match(revoked.warning!, /Retry saving/)
  assert.equal(active.at(-1), false)
  assert.equal(notifications, 1)
  close()
  assert.equal(session.open(desk, 'a'.repeat(36)).system, false)
  rmSync(path, { recursive: true })
  const retry = session.update(desk, { ...form, revision: session.state.revision })
  assert.equal(retry.warning, undefined)
  assert.equal(new OfficeSessions(root).state.system, false)
})

test('loopback system report endpoint rejects unapproved reads, stale updates and foreign origins', async t => {
  const api = createApi(() => new Dispatch())
  const host = createServer((req, res) => void api(req, res, () => res.writeHead(404).end()))
  host.listen(0, '127.0.0.1')
  await once(host, 'listening')
  t.after(() => { host.closeAllConnections(); host.close(); api.close() })
  const info = host.address()
  assert.ok(info && typeof info !== 'string')
  const base = 'http://127.0.0.1:' + info.port
  function request(data?: object, origin = base) {
    return fetch(base + (data ? '/api/session' : '/api/system'), {
      headers: { 'X-Agent-Office': '1', origin, 'Content-Type': 'application/json' },
      method: data ? 'POST' : 'GET', body: data && JSON.stringify(data),
    })
  }
  assert.equal((await request()).status, 403)
  assert.equal((await request({ ...sessionDefaults, system: 1 })).status, 409)
  assert.equal((await request({ ...sessionDefaults, system: true })).status, 409)
  assert.equal((await request({ ...sessionDefaults, system: true, revision: 0 })).status, 200)
  assert.equal((await request(undefined, 'https://example.invalid')).status, 403)
  const res = await request()
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.deepEqual((await res.json()).samples, [])
  assert.equal((await request({ ...sessionDefaults, revision: 1 })).status, 200)
  assert.equal((await request()).status, 403)
})
