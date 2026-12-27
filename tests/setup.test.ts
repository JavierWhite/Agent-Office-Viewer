import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import { checkRelease, createSetup, detectTools } from '../server/setup.ts'

test('entry point gates the real office and both optional probes behind separate actions', async t => {
  const started = { office: 0, tools: 0, github: 0 }
  const setup = createSetup(() => {
    started.office++
    return createApi(() => new Dispatch(), async () => undefined)
  }, async () => {
    started.tools++
    return { tools: [], ollama: false, models: [] }
  }, async () => {
    started.github++
    throw Error('private upstream details')
  })
  const server = createServer((req, res) => void setup(req, res, () => res.end('static')))
  t.after(() => { server.closeAllConnections(); server.close(); setup.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:' + address.port
  const headers = { 'X-Agent-Office': '1', 'Content-Type': 'application/json' }
  const post = (data: object, origin = url) => fetch(url + '/api/setup', {
    headers: { ...headers, Origin: origin }, method: 'POST', body: JSON.stringify(data),
  })
  assert.equal(await (await fetch(url)).text(), 'static')
  assert.equal((await fetch(url + '/api/setup')).status, 403)
  assert.deepEqual(Object.keys(await (await fetch(url + '/api/setup', { headers })).json()), ['version'])
  for (const route of ['session', 'atlas', 'usage', 'office', 'services']) {
    assert.equal((await fetch(url + '/api/' + route, { headers })).status, 403)
  }
  assert.equal((await post({ action: 'connect' }, 'https://example.invalid')).status, 403)
  assert.equal((await post({ action: 'updates', remote: 'https://example.invalid' })).status, 400)
  assert.equal((await post({ action: 'connect', padding: 'x'.repeat(260) })).status, 413)
  assert.deepEqual(started, { office: 0, tools: 0, github: 0 })
  assert.equal((await post({ action: 'detect' })).status, 200)
  assert.deepEqual(started, { office: 0, tools: 1, github: 0 })
  const updates = await post({ action: 'updates' })
  assert.equal(updates.status, 503)
  assert.doesNotMatch(await updates.text(), /private upstream/)
  assert.equal((await post({ action: 'connect' })).status, 200)
  assert.equal((await post({ action: 'connect' })).status, 200)
  assert.equal((await fetch(url + '/api/session', { headers })).status, 200)
  assert.deepEqual(started, { office: 1, tools: 1, github: 1 })
})

test('tool detection checks files without execution and returns neither paths nor provider errors', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'office-setup-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const suffix = process.platform === 'win32' ? '.exe' : ''
  writeFileSync(join(dir, 'codex' + suffix), 'not executable content', { mode: 0o700 })
  mkdirSync(join(dir, 'claude' + suffix))
  const state = await detectTools(['relative', dir].join(delimiter), async () => { throw Error('private') })
  assert.deepEqual(state.tools.filter(t => t.available).map(t => t.name), ['Codex'])
  assert.ok(!JSON.stringify(state).includes(dir))
  assert.equal(state.ollama, false)
  assert.deepEqual(state.models, [])
  assert.equal((await detectTools('', async () => [])).ollama, true)
})

test('release checks are read-only, stable-only, versioned and restricted to GitHub', async () => {
  const base = 'https://github.com/example/Agent-Office-Viewer/releases/tag/'
  const release = (tag: string, url = base + tag, prerelease = false) => checkRelease(async (request, options) => {
    assert.match(String(request), /^https:\/\/api\.github\.com\/repositories\/\d+\/releases\/latest$/)
    assert.equal(options?.credentials, 'omit')
    assert.equal(options?.redirect, 'error')
    assert.equal(options?.body, undefined)
    return Response.json({ tag_name: tag, html_url: url, draft: false, prerelease })
  })
  assert.equal((await release('v9999.10.0')).available, true)
  assert.equal((await release('v0.0.0')).available, false)
  await assert.rejects(release('v9.0.0', undefined, true))
  await assert.rejects(release('v1.0.0-beta'))
  await assert.rejects(release('v9.0.0', base + 'v1.0.0'))
  await assert.rejects(release('v9.0.0', 'https://example.invalid/Agent-Office-Viewer/releases/tag/v9.0.0'))
})
