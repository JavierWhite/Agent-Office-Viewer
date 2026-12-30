// From a fresh, extracted Ubuntu release directory, use the packaged runtime.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

assert.equal(process.platform, 'linux')
assert.equal(process.execPath, join(process.cwd(), 'runtime/node'))
assert.deepEqual(readdirSync('node_modules'), ['@lydell'])
assert.deepEqual(readdirSync('node_modules/@lydell').sort(), ['node-pty', 'node-pty-linux-x64'])
const test = createServer((_req, res) => res.end('QA'))
test.listen(0, '127.0.0.1')
await once(test, 'listening')
const port = test.address().port
const origin = 'http://127.0.0.1:' + port
const env = {
  HOME: process.env.HOME, TMPDIR: process.env.TMPDIR,
  PATH: '/usr/bin:/bin', AGENT_OFFICE_PORT: String(port),
}
const start = () => spawn('./Agent-Office.sh', [], { env, timeout: 30000 })
try {
  const duplicate = start()
  const [code] = await once(duplicate, 'exit')
  assert.equal(code, 1)
  assert.equal(await (await fetch(origin)).text(), 'QA')
} finally { test.closeAllConnections(); test.close() }
const server = start()
try {
  await once(server.stdout, 'data', { signal: AbortSignal.timeout(12000) })
  const headers = { 'X-Agent-Office': '1', Origin: origin, 'Content-Type': 'application/json' }
  const get = path => fetch(origin + path, { headers, signal: AbortSignal.timeout(5000) })
  const html = await (await get('/')).text()
  assert.equal(html, readFileSync('dist/index.html', 'utf8'))
  const files = [...html.matchAll(/"(\/assets\/[\w.-]+)"/g)]
  assert(files.length >= 2)
  for (const [,name] of files) {
    assert.deepEqual(Buffer.from(await (await get(name)).arrayBuffer()), readFileSync('dist' + name))
  }
  assert.equal((await get('/api/session')).status, 403)
  assert.equal((await (await get('/api/setup')).json()).version, JSON.parse(readFileSync('package.json')).version)
  const post = from => fetch(origin + '/api/setup', {
    headers: { ...headers, Origin: from }, method: 'POST', body: JSON.stringify({ action: 'connect' }),
  })
  assert.equal((await post('https://example.invalid')).status, 403)
  assert.equal((await post(origin)).status, 200)
  assert.equal((await get('/api/session')).status, 200)
  const project = join(process.env.HOME, 'terminal-check')
  mkdirSync(project, { recursive: true })
  const terminal = body => fetch(origin + '/api/terminal', { headers, method: 'POST', body: JSON.stringify(body) })
    .then(res => res.json())
  const { id } = await terminal({ action: 'open', path: project })
  const stream = await get('/api/terminal?id=' + id)
  while (!(await terminal({ action: 'input', id, data: 'rm -rf x; echo $((40+2))-works\rexit\r' })).ready)
    await new Promise(resolve => setTimeout(resolve, 50))
  const output = await stream.text()
  assert.match(output, /Blocked by Agent Office[^]*42-works/)
  console.log('Ubuntu package passed startup, port conflict, assets, consent, isolated Live session and terminal.')
} finally {
  if (server.exitCode === null) server.kill()
}
