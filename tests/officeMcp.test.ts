import assert from 'node:assert/strict'
import childProcess, { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { test } from 'node:test'
import { OfficeMcp } from '../server/officeMcp.ts'

test('office utilities use actual MCP initialization, listing and concurrent read-only calls', async t => {
  const lost = t.mock.fn()
  const client = new OfficeMcp('office-utils', lost)
  t.after(() => client.close())
  await assert.rejects(client.call('get_office_time'), /not connected/)
  assert.deepEqual(await client.connect(), ['get_office_time', 'get_review_checklist'])
  await assert.rejects(client.connect(), /fresh/)
  const started = Date.now()
  const [stamp, checklist] = await Promise.all([
    client.call('get_office_time'), client.call('get_review_checklist'),
  ])
  // Two processes can disagree by a clock tick, notably on Windows.
  const tolerance = 1000
  const reported = Date.parse(stamp)
  assert.ok(reported >= started - tolerance && reported <= Date.now() + tolerance, stamp)
  assert.match(checklist, /independent reviewer/)
  await assert.rejects(client.call('unknown'), /not allowed/)
  client.close()
  client.close()
  assert.equal(lost.mock.callCount(), 0)
  await assert.rejects(client.call('get_office_time'), /not connected/)
  await assert.rejects(client.connect(), /fresh/)
})

test('disconnect on exit notifies once and leaves other sessions intact', { timeout: 7000 }, async t => {
  const spawn = t.mock.method(childProcess, 'spawn')
  let lost = 0
  const client = new OfficeMcp('office-utils', () => { lost++ })
  const other = new OfficeMcp('office-utils', () => {})
  t.after(() => { client.close(); other.close() })
  await client.connect()
  const owned = spawn.mock.calls[0].result!
  await other.connect()
  const closed = once(owned, 'close')
  owned.kill()
  await closed
  await assert.rejects(client.call('get_review_checklist'), /not connected/)
  assert.match(await other.call('get_review_checklist'), /acceptance/)
  assert.equal(lost, 1)
})

test('unanswered requests reject on deadline and terminate only their owned child', async t => {
  const spawn = t.mock.method(childProcess, 'spawn')
  const lost = t.mock.fn()
  const client = new OfficeMcp('office-utils', lost)
  t.after(() => client.close())
  await client.connect()
  const owned = spawn.mock.calls[0].result!
  const exit = once(owned, 'exit')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const result = client.call('get_office_time')
  t.mock.timers.tick(5001)
  await assert.rejects(result, /timed out/)
  await exit
  assert.equal(lost.mock.callCount(), 1)
})

test('an unresponsive but running worker loses its connection without calling tools', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const spawn = t.mock.method(childProcess, 'spawn')
  const lost = t.mock.fn()
  const client = new OfficeMcp('office-utils', lost)
  t.after(() => client.close())
  await client.connect()
  const owned = spawn.mock.calls[0].result!
  const write = t.mock.method(owned.stdin!, 'write')
  const exit = once(owned, 'exit')
  t.mock.timers.tick(15000)
  assert.equal(write.mock.callCount(), 1)
  assert.equal(JSON.parse(String(write.mock.calls[0].arguments[0])).method, 'ping')
  t.mock.timers.tick(5001)
  await exit
  assert.equal(lost.mock.callCount(), 1)
})

test('the worker rejects arbitrary tools and arguments without echoing payloads', () => {
  const requests = [
    { id: 1, method: 'tools/list' },
    { id: 2, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { method: 'notifications/initialized' },
    { id: 3, method: 'tools/call', params: { name: 'private-tool' } },
    { id: 4, method: 'tools/call', params: { name: 'get_office_time', arguments: { data: 'private-field' } } },
    { id: 5, method: 'ping' },
  ]
  const output = execFileSync(process.execPath, ['server/officeMcpWorker.mjs'], {
    input: requests.map(item => JSON.stringify({ jsonrpc: '2.0', ...item })).join('\n') + '\n',
    encoding: 'utf8', timeout: 5000, windowsHide: true, env: {},
  })
  assert.doesNotMatch(output, /private/)
  const replies = output.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies.map(r => r.id), [1, 2, 3, 4, 5])
  assert.deepEqual(replies.filter(r => r.error).map(r => r.id), [1, 3, 4])
})

test('unavailable private adapters and unrecognized server IDs never spawn', async t => {
  const spawn = t.mock.method(childProcess, 'spawn')
  const unknown = new OfficeMcp('untrusted' as 'office-utils', () => {})
  await assert.rejects(unknown.connect(), /handshake/)
  const client = new OfficeMcp('office_portraits', () => {})
  t.after(() => client.close())
  await assert.rejects(client.call('generate_portrait'), /not allowed/)
  assert.equal(spawn.mock.callCount(), 0)
  await assert.rejects(client.connect(), /handshake/)
  assert.equal(spawn.mock.callCount(), 0)
})
