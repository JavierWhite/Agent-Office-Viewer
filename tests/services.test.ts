import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as http, type ServerResponse } from 'node:http'
import { createServer as tcp, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import { ServiceRegistry } from '../server/services.ts'
import {
  maxServices, serviceInterval, serviceStaleAfter, validateService,
  type Service, type ServiceInput, type ServiceSnapshot,
} from '../src/types/services.ts'

function registry(t: TestContext, directory?: string) {
  const value = new ServiceRegistry(directory)
  t.after(() => value.close())
  return value
}

function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'office-services-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

async function listen(t: TestContext, server: Server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return address.port
}

function add(book: ServiceRegistry, port: number, extra: Partial<ServiceInput> = {}) {
  const input = { name: 'Fixture', type: 'http', host: '127.0.0.1', port, ...extra }
  return book.change({ action: 'add', input }).services.at(-1)!
}

const target = ({ id, version }: Service) => ({ id, version })
const scan = (...services: Service[]) => ({ action: 'scan', targets: services.map(target), confirmed: true })
const start = (service: Service) => ({ action: 'start', ...target(service), confirmed: true })

function idle(book: ServiceRegistry): Promise<Service[]> {
  return new Promise((resolve) => {
    function check(snapshot: ServiceSnapshot) {
      if (snapshot.services.some((s) => s.checking)) return
      unsubscribe()
      resolve(snapshot.services)
    }
    const unsubscribe = book.subscribe(check)
    check(book.snapshot())
  })
}

test('exact authorities, paths and types are checked before normalization without echoing secrets', () => {
  const base = { name: 'API', type: 'http' }
  assert.deepEqual(validateService({ ...base, url: 'http://localhost/ready' }),
    { ...base, host: 'localhost', port: 80, path: '/ready' })
  assert.deepEqual(validateService({ ...base, type: 'https', url: 'https://[::1]', path: '/v2/health' }),
    { ...base, type: 'https', host: '[::1]', port: 443, path: '/v2/health' })
  assert.deepEqual(validateService({ ...base, type: 'tcp', url: 'tcp://127.0.0.1:1234' }),
    { ...base, type: 'tcp', host: '127.0.0.1', port: 1234, path: '' })
  for (const authority of [
    '127.1', '127.0.0.2', '127.00.0.1', '0x7f000001', '2130706433', '0.0.0.0', '[::ffff:' + '127.0.0.1' + ']',
    '[' + '0:'.repeat(7) + '1]', '::1', 'localhost.', 'example.invalid', 'user:pass@localhost', 'localhost@127.0.0.1',
    'localhost:1-10', 'localhost:0', 'localhost:65536', 'localhost:080', 'localhost:8,9', 'localhost\\@127.0.0.1',
  ]) {
    assert.equal(typeof validateService({ ...base, url: 'http://' + authority }), 'string', authority)
    assert.equal(typeof validateService({ ...base, host: authority, port: 100 }), 'string', authority)
  }
  for (const path of [
    '?q', '#fragment', '//host', '/%2f', '/a/../health', '/./health', '/?abc', '/x#fragment',
    '/bad\\path', '/test\r\nHost: another', 'relative', '/a b', '/x'.repeat(130),
  ]) assert.equal(typeof validateService({ ...base, host: 'localhost', port: 3210, path }), 'string', path)
  for (const extra of [
    { type: 'tcp', url: 'tcp://localhost' }, { type: 'tcp', url: 'tcp://localhost:3/test' },
    { url: 'http://localhost', host: 'localhost', port: 12 }, { url: 'https://localhost' },
    { url: 'http://localhost/check', path: '/different' }, { host: 'localhost', port: '8080' },
    { url: 'http://localhost', headers: { Host: 'example.invalid' } },
  ]) assert.equal(typeof validateService({ ...base, ...extra }), 'string')
  for (const value of [
    'sk-' + 'x'.repeat(28), 'ghp_' + 'y'.repeat(28), 'AKIA' + 'Z'.repeat(16),
    '-----BEGIN ' + 'RSA PRIVATE KEY-----', 'token/hidden-value', 'api_key=private', '123a'.repeat(10),
    'http://' + ['user', 'example'].join(':') + '@localhost',
  ]) {
    for (const extra of [{ name: value }, { path: '/' + value }]) {
      const error = validateService({ ...base, host: 'localhost', port: 8080, ...extra })
      assert.ok(typeof error === 'string' && !error.includes(value))
    }
  }
})

test('only confirmed current selections send GET, with no redirects or response data in snapshots', async (t) => {
  const visits: string[] = []
  const server = http((req, res) => {
    visits.push(req.method + ' ' + req.url)
    assert.equal(req.headers.authorization, undefined)
    assert.equal(req.headers.cookie, undefined)
    assert.match(req.headers.host!, /^localhost:\d+$/)
    if (req.url === '/go') res.writeHead(302, { Location: '/never-follow' })
    else if (req.url === '/ready') res.writeHead(204)
    else res.writeHead(503, 'private message')
    res.end('private body')
  })
  const port = await listen(t, server)
  const book = registry(t)
  const services = ['/go', '/ready', '/other'].map((path) => add(book, port, { host: 'localhost', path }))
  assert.ok(services.every((s) => s.paused && !s.checking && s.status === 'unknown'))
  const before = book.snapshot()
  for (const command of [
    { ...scan(...services), confirmed: false }, { ...start(services[0]), confirmed: 'true' },
    scan(), scan(services[0], services[0]), scan(services[0], { ...services[1], version: 0 }),
    scan(...Array<Service>(9).fill(services[0])),
  ]) assert.throws(() => book.change(command))
  assert.deepEqual(book.snapshot(), before)
  assert.deepEqual(visits, [])
  const revisions: number[] = []
  const unsubscribe = book.subscribe((s) => {
    revisions.push(s.revision)
    s.services.length = 0
  })
  const checking = book.change(scan(...services))
  assert.ok(checking.services.every((s) => s.checking && s.paused))
  assert.throws(() => book.change(scan(checking.services[0])))
  const results = await idle(book)
  unsubscribe()
  assert.deepEqual(visits.sort(), ['GET /go', 'GET /other', 'GET /ready'])
  assert.deepEqual(results.map((s) => s.status), ['unknown', 'alive', 'unknown'])
  assert.deepEqual(results.map((s) => s.reason), ['HTTP 302', 'HTTP 204', 'HTTP 503'])
  assert.equal(results[1].lastSuccess, results[1].checkedAt)
  assert.ok(results.every((s) => s.paused && !s.checking && s.latency !== undefined))
  assert.doesNotMatch(JSON.stringify(results), /private|never-follow/)
  assert.equal(revisions.length, 4)
  assert.ok(revisions.every((n, i) => !i || n > revisions[i - 1]))
  assert.throws(() => book.change(start(services[0])))
})

test('TCP connect sends no payload, refusal and timeout never imply a stopped process', { timeout: 8000 }, async (t) => {
  let bytes = 0
  const listener = tcp((socket) => socket.on('data', (data: Buffer) => { bytes += data.length }))
  const port = await listen(t, listener)
  const book = registry(t)
  const service = add(book, port, { type: 'tcp' })
  book.change(scan(service))
  const [alive] = await idle(book)
  assert.equal(alive.status, 'alive')
  listener.close()
  await once(listener, 'close')
  assert.equal(bytes, 0)
  book.change(scan(alive))
  const [refused] = await idle(book)
  assert.equal(refused.status, 'unreachable')
  assert.match(refused.reason, /refused/)
  assert.equal(refused.lastSuccess, alive.lastSuccess)
  const slow = await listen(t, http(() => {}))
  book.change(scan(add(book, slow)))
  const timed = (await idle(book))[1]
  assert.equal(timed.status, 'unreachable')
  assert.match(timed.reason, /Timed out/)
  assert.equal(timed.lastSuccess, undefined)
})

test('a failed TLS handshake is unknown and does not retry over plaintext', async (t) => {
  let connections = 0
  const port = await listen(t, tcp((socket) => {
    connections++
    socket.once('error', () => {})
    socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n'))
  }))
  const book = registry(t)
  book.change(scan(add(book, port, { type: 'https' })))
  const [result] = await idle(book)
  assert.equal(result.status, 'unknown')
  assert.match(result.reason, /TLS/)
  assert.equal(connections, 1)
})

test('pausing, editing or deleting a monitored endpoint invalidates in-flight checks', async (t) => {
  const listener = http()
  const port = await listen(t, listener)
  const book = registry(t)
  let service = add(book, port)
  for (const action of ['pause', 'edit', 'delete']) {
    const request = once(listener, 'request')
    const running = book.change(start(service)).services[0]
    const [, response] = await request
    const closed = once(response, 'close')
    const next = book.change({
      action, ...target(running),
      input: { name: 'Edited', host: 'localhost', type: 'http', port, path: '/new' },
    })
    await closed
    await nextTurn()
    assert.deepEqual(book.snapshot(), next)
    if (action === 'delete') assert.equal(next.services.length, 0)
    else {
      service = next.services[0]
      assert.ok(service.paused && !service.checking)
      assert.equal(service.checkedAt, undefined)
      if (action === 'edit') assert.equal(service.path, '/new')
    }
  }
})

test('batch size and concurrent checks are bounded, queued checks can be cancelled', async (t) => {
  const waiting: ServerResponse[] = []
  const visits: string[] = []
  let peak = 0
  const listener = http((req, res) => {
    visits.push(req.url!)
    waiting.push(res)
    peak = Math.max(peak, waiting.length)
    if (visits.length === 4 || visits.length === 7) {
      if (visits.length === 4) {
        const queued = book.snapshot().services[7]
        book.change({ action: 'pause', ...target(queued) })
      }
      for (const reply of waiting.splice(0)) reply.writeHead(200).end()
    }
  })
  const port = await listen(t, listener)
  const book = registry(t)
  const services = Array.from({ length: maxServices }, (_, i) => add(book, port, { path: '/' + i }))
  assert.throws(() => add(book, port), /full/)
  assert.throws(() => book.change(scan(...services.slice(0, 9))))
  book.change(scan(...services.slice(0, 8)))
  const results = await idle(book)
  assert.equal(peak, 4)
  assert.equal(results.filter((s) => s.status === 'alive').length, 7)
  assert.equal(visits.includes('/7'), false)
  assert.equal(results[7].checkedAt, undefined)
})

test('periodic checks require start, edits pause and last success goes stale after restart', async (t) => {
  let visits = 0
  const port = await listen(t, http((_, res) => { visits++; res.writeHead(204).end() }))
  const dir = temporary(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 100000 })
  const book = registry(t, dir)
  const service = add(book, port)
  t.mock.timers.tick(serviceInterval * 2)
  assert.equal(visits, 0)
  book.change(start(service))
  const [first] = await idle(book)
  t.mock.timers.tick(serviceInterval - 1)
  assert.equal(visits, 1)
  t.mock.timers.tick(1)
  const [again] = await idle(book)
  assert.equal(visits, 2)
  assert.equal(first.changedAt, again.changedAt)
  assert.equal(first.version, again.version)
  assert.ok(again.lastSuccess! > first.lastSuccess!)
  book.close()
  const restarted = registry(t, dir)
  const loaded = restarted.snapshot().services[0]
  assert.ok(loaded.paused && !loaded.checking && !loaded.stale)
  assert.equal(loaded.lastSuccess, again.lastSuccess)
  assert.throws(() => restarted.change(start(again)))
  t.mock.timers.tick(serviceStaleAfter - 1)
  assert.equal(restarted.snapshot().services[0].stale, false)
  t.mock.timers.tick(1)
  assert.equal(restarted.snapshot().services[0].stale, true)
  assert.equal(visits, 2)
  const edited = restarted.change({
    action: 'edit', ...target(loaded), input: { name: 'New', host: 'localhost', port, type: 'tcp' },
  }).services[0]
  assert.ok(edited.paused && !edited.checking && !edited.stale)
  assert.equal(edited.lastSuccess, undefined)
  assert.equal(edited.checkedAt, undefined)
})

test('damaged local data is not exposed, checked or overwritten', (t) => {
  const directory = temporary(t)
  const path = join(directory, 'services.json')
  const contents = '{"revision":1,"services":[{"reason":"private response","host":"example.invalid"}]}'
  writeFileSync(path, contents)
  const book = registry(t, directory)
  assert.match(book.snapshot().problem!, /registry/)
  assert.doesNotMatch(JSON.stringify(book.snapshot()), /private response|example.invalid/)
  assert.throws(() => add(book, 8080))
  assert.equal(readFileSync(path, 'utf8'), contents)
})

test('a failed atomic commit leaves the previous snapshot intact and no temporary file', (t) => {
  const directory = temporary(t)
  const book = registry(t, directory)
  const before = book.snapshot()
  mkdirSync(join(directory, 'services.json'))
  assert.throws(() => add(book, 8080), /Could not save/)
  assert.deepEqual(book.snapshot(), before)
  assert.deepEqual(readdirSync(directory), ['services.json'])
})

test('the local API protects service actions and streams each revision to Atlas', { timeout: 5000 }, async (t) => {
  const book = registry(t)
  const api = createApi(() => new Dispatch(), async () => undefined, () => book)
  const server = http((req, res) => void api(req, res, () => res.end()))
  const origin = 'http://127.0.0.1:' + await listen(t, server)
  t.after(() => server.closeAllConnections())
  let visits = 0
  const port = await listen(t, http((_req, res) => {
    visits++
    res.writeHead(200).end('private fixture response')
  }))
  const headers = { origin, 'X-Agent-Office': '1', 'Content-Type': 'application/json' }
  const post = (value: unknown, from = origin) => fetch(origin + '/api/services', {
    method: 'POST', headers: { ...headers, origin: from }, body: JSON.stringify(value),
  })
  const stream = await fetch(origin + '/api/atlas', { headers: { ...headers, accept: 'application/x-ndjson' } })
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  async function frame(): Promise<ServiceSnapshot> {
    while (!buffer.includes('\n')) {
      const { done, value } = await reader.read()
      assert.equal(done, false)
      buffer += value
    }
    const end = buffer.indexOf('\n')
    const line = buffer.slice(0, end)
    buffer = buffer.slice(end + 1)
    assert.doesNotMatch(line, /private fixture response/)
    return JSON.parse(line).services
  }
  assert.deepEqual((await frame()).services, [])
  const add = { action: 'add', input: { name: 'Test', type: 'http', host: 'localhost', port, path: '/ready' } }
  assert.equal((await post(add, 'https://example.invalid')).status, 403)
  const created = await (await post(add)).json()
  assert.deepEqual(await frame(), created)
  const service = created.services[0]
  assert.equal((await post({ ...scan(service), confirmed: false })).status, 409)
  assert.equal(visits, 0)
  const checking = await (await post(scan(service))).json()
  assert.deepEqual(await frame(), checking)
  assert.ok(checking.services[0].checking)
  const result = await frame()
  assert.ok(result.revision > checking.revision)
  assert.equal(result.services[0].status, 'alive')
  assert.equal(result.services[0].paused, true)
  assert.equal((await post(scan(service))).status, 409)
  assert.equal(visits, 1)
  await reader.cancel()
})
