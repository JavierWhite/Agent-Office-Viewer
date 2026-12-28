import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createOfficeWindows } from '../server/officeWindows.ts'

const grace = 120
async function fixture(t: TestContext, confirmationMs = 30_000) {
  const state = { busy: false, stopped: 0 }
  const windows = createOfficeWindows({
    busy: () => state.busy, stop: () => { state.stopped++ }, grace, recheck: 20, confirmationMs,
  })
  const server = createServer((req, res) => void windows.handle(req, res, () => res.end('next')))
  t.after(() => { windows.close(); server.closeAllConnections(); server.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:' + address.port
  async function post(body: object, headers: Record<string, string> = {}) {
    const res = await fetch(url + '/api/window', {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'X-Agent-Office': '1', 'Content-Type': 'application/json', Origin: url, ...headers },
    })
    return { status: res.status, body: await res.json() }
  }
  return { state, post, url }
}

test('the server stops once, only after the last window closes and the grace period ends', async t => {
  const { state, post } = await fixture(t)
  const [a, b] = [randomUUID(), randomUUID()]
  assert.deepEqual(await post({ action: 'open', id: a }), { status: 200, body: { busy: false } })
  await post({ action: 'open', id: b })
  await post({ action: 'closing', id: a })
  await wait(grace * 2)
  assert.equal(state.stopped, 0, 'another window is open')
  await post({ action: 'closing', id: b })
  await wait(grace / 3)
  assert.equal(state.stopped, 0, 'still inside the grace period')
  await wait(grace * 2)
  assert.equal(state.stopped, 1)
  assert.deepEqual(await post({ action: 'open', id: randomUUID() }), { status: 409, body: { stopping: true } })
  await post({ action: 'closing', id: b })
  await wait(grace * 2)
  assert.equal(state.stopped, 1)
})

test('refreshing, restoring or duplicating a page keeps the server running', async t => {
  const { state, post } = await fixture(t)
  const [first, second, copy] = [randomUUID(), randomUUID(), randomUUID()]
  await post({ action: 'open', id: first })
  await post({ action: 'closing', id: first })
  await post({ action: 'open', id: second, previous: first })
  // A late check-in from the page that closed must not count as a window.
  await post({ action: 'open', id: first })
  await wait(grace * 2)
  assert.equal(state.stopped, 0, 'refresh')
  await post({ action: 'closing', id: second })
  await post({ action: 'open', id: second, resume: true })
  await wait(grace * 2)
  assert.equal(state.stopped, 0, 'restored from the back-forward cache')
  await post({ action: 'open', id: copy })
  await post({ action: 'closing', id: copy })
  await wait(grace * 2)
  assert.equal(state.stopped, 0, 'original remains open')
  await post({ action: 'closing', id: second })
  await wait(grace * 2)
  assert.equal(state.stopped, 1)
})

test('a discarded page is replaced and an unknown page never starts a shutdown', async t => {
  const { state, post } = await fixture(t)
  const [lost, reloaded] = [randomUUID(), randomUUID()]
  await post({ action: 'closing', id: randomUUID() })
  await wait(grace * 2)
  assert.equal(state.stopped, 0)
  await post({ action: 'open', id: lost })
  await post({ action: 'open', id: reloaded, previous: lost })
  await post({ action: 'closing', id: reloaded })
  await wait(grace * 2)
  assert.equal(state.stopped, 1, 'the lost page no longer holds the server open')
})

test('active work finishes before an automatic stop and blocks an unconfirmed one', async t => {
  const { state, post } = await fixture(t)
  const id = randomUUID()
  state.busy = true
  assert.deepEqual((await post({ action: 'open', id })).body, { busy: true })
  const warning = await post({ action: 'stop', id })
  assert.equal(warning.status, 409)
  assert.equal(warning.body.busy, true)
  assert.equal((await post({ action: 'stop', id, force: 'yes' })).status, 409)
  await post({ action: 'closing', id })
  await wait(grace * 3)
  assert.equal(state.stopped, 0, 'work continues without a window')
  state.busy = false
  await wait(grace)
  assert.equal(state.stopped, 1)
})

test('stop requires a registered window and a fresh confirmation for that window', async t => {
  const { state, post } = await fixture(t)
  const id = randomUUID(), other = randomUUID()
  assert.equal((await post({ action: 'stop', id })).status, 403)
  state.busy = true
  assert.equal((await post({ action: 'stop', id, force: true })).status, 403)
  await post({ action: 'open', id })
  await post({ action: 'open', id: other })
  const forced = { action: 'stop', id, force: true }
  assert.equal((await post(forced)).status, 409)
  const first = (await post({ action: 'stop', id })).body.confirmation
  assert.equal(typeof first, 'string')
  assert.equal((await post({ ...forced, id: other, confirmation: first })).status, 409)
  assert.equal((await post({ ...forced, confirmation: randomUUID() })).status, 409)
  assert.equal((await post({ ...forced, confirmation: first })).status, 409)
  const next = (await post({ action: 'stop', id })).body.confirmation
  await post({ action: 'closing', id })
  assert.equal((await post({ ...forced, confirmation: next })).status, 403)
  await post({ action: 'open', id, resume: true })
  assert.equal((await post({ ...forced, confirmation: next })).status, 409)
  assert.equal(state.stopped, 0)
})

test('expired confirmations cannot interrupt work', async t => {
  const { state, post } = await fixture(t, 10)
  const id = randomUUID()
  state.busy = true
  await post({ action: 'open', id })
  const { confirmation } = (await post({ action: 'stop', id })).body
  await wait(30)
  assert.equal((await post({ action: 'stop', id, force: true, confirmation })).status, 409)
  assert.equal(state.stopped, 0)
})

test('a confirmed stop interrupts work and answers the page first', async t => {
  const { state, post } = await fixture(t)
  state.busy = true
  const id = randomUUID()
  await post({ action: 'open', id })
  const { confirmation } = (await post({ action: 'stop', id })).body
  await post({ action: 'open', id })
  const request = { action: 'stop', id, force: true, confirmation }
  assert.deepEqual(await post(request), { status: 200, body: { stopping: true } })
  assert.equal((await post(request)).status, 409)
  await wait(50)
  assert.equal(state.stopped, 1)
})

test('other sites, malformed requests and other routes cannot stop the server', async t => {
  const { state, post, url } = await fixture(t)
  const id = randomUUID()
  assert.equal((await post({ action: 'stop', id, force: true }, { Origin: 'https://example.invalid' })).status, 403)
  assert.equal((await post({ action: 'stop', id, force: true }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await post({ action: 'stop', id, force: true }, { 'X-Agent-Office': '' })).status, 403)
  assert.equal((await post({ action: 'stop', id, force: true }, { 'Content-Type': 'text/plain' })).status, 405)
  assert.equal((await fetch(url + '/api/window', { headers: { 'X-Agent-Office': '1' } })).status, 405)
  assert.equal((await post({ action: 'stop', id: 'window', force: true })).status, 400)
  assert.equal((await post({ action: 'restart', id })).status, 400)
  assert.equal((await post({ action: 'stop', id, padding: 'x'.repeat(260) })).status, 413)
  assert.equal(await (await fetch(url + '/api/setup')).text(), 'next')
  await wait(50)
  assert.equal(state.stopped, 0)
})

test('the packaged server exits cleanly when a page asks it to stop', { timeout: 15000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), 'window-test-'))
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  assert.ok(address && typeof address !== 'string')
  const { port } = address
  await new Promise(resolve => probe.close(resolve))
  const child = spawn(process.execPath, [join(import.meta.dirname, '../server/start.ts')], {
    env: { ...process.env, AGENT_OFFICE_PORT: String(port), HOME: root, LOCALAPPDATA: root, USERPROFILE: root },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  try {
    await once(child.stdout, 'data', { signal: AbortSignal.timeout(10000) })
    const origin = 'http://127.0.0.1:' + port
    const exit = once(child, 'exit')
    const id = randomUUID()
    const post = (action: string) => fetch(origin + '/api/window', {
      method: 'POST', body: JSON.stringify({ action, id }),
      headers: { 'X-Agent-Office': '1', 'Content-Type': 'application/json', Origin: origin },
    })
    assert.equal((await post('open')).status, 200)
    const res = await post('stop')
    assert.deepEqual(await res.json(), { stopping: true })
    assert.deepEqual(await exit, [0, null])
  } finally {
    child.kill()
    rmSync(root, { recursive: true, force: true })
  }
})
