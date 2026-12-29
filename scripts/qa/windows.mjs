// Invoked by windows.ps1 with the runtime from the portable ZIP.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import console from 'node:console'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as listenForHelpers } from 'node:net'
import { join } from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'
import { testBrowser } from './window.mjs'

const { AbortSignal, fetch } = globalThis
const [installer, portable, USERPROFILE, APPDATA] = process.argv.slice(2)
const installed = join(process.cwd(), 'Installed office')
const launcherName = 'Agent Office.exe'
const loopback = '127.0.0.1'
const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
  .filter(Boolean).map(root => join(root, 'Microsoft/Edge/Application/msedge.exe')).find(existsSync)
assert(edge, 'Edge required for browser and app-window checks')
assert.equal(process.execPath.toLowerCase(), join(portable, 'runtime/node.exe').toLowerCase())
assert.equal(process.env.PATH, join(process.env.SystemRoot, 'System32'))
assert.deepEqual(readdirSync(join(portable, 'node_modules/@lydell')).sort(), ['node-pty', 'node-pty-win32-x64'])
assert.deepEqual(readdirSync(join(portable, 'node_modules')), ['@lydell'])
assert(process.platform === 'win32' && process.arch === 'x64' && process.versions.node.startsWith('24.'))

async function run(exe, args, success = true, env = process.env) {
  const child = spawn(exe, args, { env, windowsHide: true, stdio: 'ignore', timeout: 60000 })
  const [code, signal] = await once(child, 'exit')
  assert(!signal && Number.isInteger(code), args[0] + ' timed out or crashed')
  assert.equal(code === 0, success, args[0] + ' unexpected exit code ' + code)
}

async function checkLifetime() {
  const root = join(process.cwd(), 'Synthetic lifetime')
  mkdirSync(root)
  for (const dir of ['dist', 'server', 'runtime']) mkdirSync(join(root, dir))
  const app = join(root, launcherName)
  copyFileSync(join(portable, launcherName), app)
  copyFileSync(process.execPath, join(root, 'runtime/node.exe'))
  copyFileSync(join(import.meta.dirname, 'windows-child.mjs'), join(root, 'server/start.ts'))
  writeFileSync(join(root, 'dist/index.html'), 'Windows lifetime fixture')
  writeFileSync(join(root, 'package.json'), '{"type":"module"}')
  const connections = new Map()
  const witness = listenForHelpers(socket => {
    socket.on('error', () => socket.destroy())
    socket.once('data', data => {
      const name = data.toString()
      connections.set(name, socket)
      socket.once('close', () => connections.delete(name))
    })
  })
  witness.listen(0, loopback)
  await once(witness, 'listening')
  const probe = createServer()
  probe.listen(0, loopback)
  await once(probe, 'listening')
  const env = { ...process.env, OFFICE_QA_WITNESS: String(witness.address().port),
    AGENT_OFFICE_PORT: String(probe.address().port) }
  await new Promise(resolve => probe.close(resolve))
  async function expectRoles(expected) {
    const roles = () => [...connections.keys()].sort().join('')
    const until = Date.now() + 6000
    while (roles() !== expected && Date.now() < until) await sleep(50)
    assert.equal(roles(), expected, 'Unexpected server or descendant lifetime')
  }
  try {
    for (const how of ['stop', 'server exit']) {
      await run(app, ['/serve'], true, env)
      await expectRoles('GHS')
      await run(app, ['/check'], true, env)
      if (how === 'stop') await run(app, ['/stop'], true, env)
      else connections.get('S').end()
      await expectRoles('')
      await run(app, ['/check'], false, env)
      console.log('Server, helper and grandchild closed on', how)
    }
  } finally {
    for (const socket of connections.values()) socket.destroy()
    witness.close()
  }
}

function inventory(dir) {
  const files = new Map()
  for (const relative of readdirSync(dir, { recursive: true })) {
    const path = join(dir, relative)
    const entry = lstatSync(path)
    assert(!entry.isSymbolicLink(), 'Package contains a link')
    if (entry.isDirectory()) continue
    assert(entry.isFile())
    files.set(relative, createHash('sha256').update(readFileSync(path)).digest('hex'))
  }
  return files
}

async function exercise(root, edition) {
  const app = join(root, launcherName)
  const launch = (verb, ok) => run(app, [verb], ok)
  // Simulate an unrelated service only on a port owned by this test.
  const other = createServer((req, res) => res.end('Occupied by QA'))
  other.listen(0, loopback)
  await once(other, 'listening')
  const port = other.address().port
  process.env.AGENT_OFFICE_PORT = String(port)
  const origin = 'http://' + loopback + ':' + port
  const get = route => fetch(origin + route, {
    redirect: 'error', headers: { 'X-Agent-Office': '1' }, signal: AbortSignal.timeout(5000),
  })
  try {
    await launch('/serve', false)
    await launch('/stop', false)
    assert.equal(await (await get('/')).text(), 'Occupied by QA')
  } finally {
    await new Promise(resolve => other.close(resolve))
  }
  console.log(edition, 'occupied port refused, existing service unchanged')
  // The Windows launcher owns only its own temporary record, even when
  // two folders contain the same version. All paths here are guest fixtures.
  const key = join(root, 'runtime', 'node.exe').toUpperCase() + '|' + port
  const id = createHash('sha256').update(key).digest('hex').slice(0, 24).toUpperCase()
  const record = join(process.env.TEMP, 'AgentOffice-' + id + '.pid')
  writeFileSync(record, '123 ', { flag: 'wx' })
  await launch('/smoke')
  assert(!existsSync(record), 'Stopped smoke session retained a process record')
  await launch('/serve')
  try {
    await launch('/check')
    const original = readFileSync(record, 'utf8')
    assert.match(original, /^[1-9]\d* [1-9]\d*$/)
    try {
      writeFileSync(record, '123 ')
      for (const verb of ['/check', '/serve', '/stop']) await launch(verb, false)
      assert.equal((await get('/')).status, 200, 'Incomplete record stopped a running server')
    } finally {
      writeFileSync(record, original)
    }
    await launch('/check')
    console.log(edition, 'stale record recovery and ownership rejection passed')
    await launch('/serve') // Same installation only
    const secondCopy = join(root === portable ? installed : portable, launcherName)
    for (const verb of ['/check','/serve','/stop']) {
      await run(secondCopy, [verb], false)
      await launch('/check')
    }
    console.log(edition, 'other copy of this build refused to reuse or stop the server')
    const page = await get('/')
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/)
    assert.equal(await page.text(), readFileSync(join(root, 'dist/index.html'), 'utf8'))
    const setup = await get('/api/setup')
    assert.equal(setup.status, 200)
    assert.equal((await setup.json()).version, JSON.parse(readFileSync(join(root, 'package.json'))).version)
    assert.equal((await get('/api/office')).status, 403, 'Office data available before consent')
    for (const mode of ['web', 'desktop']) {
      await testBrowser(edge, origin, mode, edition + '-' + mode, { USERPROFILE, APPDATA })
      assert.equal((await get('/api/office')).status, 403, 'Demo opened a live session')
    }
    const connect = await fetch(origin + '/api/setup', {
      method: 'POST', headers: { Origin: origin, 'X-Agent-Office': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'connect' }),
    })
    assert.equal(connect.status, 200)
    assert.equal((await get('/api/session')).status, 200)
    console.log(edition, 'isolated Live session started after consent')
  } finally {
    await launch('/stop')
  }
  await launch('/check', false)
  console.log(edition, 'launcher, web, app window and shutdown passed')
}

const preserve = 'Unrelated sample'
const occupied = join(process.cwd(), 'Already in use')
mkdirSync(occupied)
writeFileSync(join(occupied, 'notes.txt'), preserve)
const previous = inventory(occupied)
await run(installer, ['/test-install', occupied], false)
assert.deepEqual(inventory(occupied), previous)
await run(installer, ['/test-install', installed])
const expected = inventory(portable)
assert.deepEqual(inventory(installed), expected, 'Installed files must match ZIP')
console.log('Installed and portable files identical:', expected.size)

await checkLifetime()
await exercise(portable, 'portable')
await exercise(installed, 'installed')
assert.deepEqual(inventory(portable), expected, 'Portable package changed during use')
writeFileSync(join(installed, 'notes.txt'), preserve)
await run(installer, ['/test-uninstall', installed])
assert.equal(readFileSync(join(installed, 'notes.txt'), 'utf8'), preserve)
assert(!existsSync(join(installed, launcherName)))
assert(!existsSync(join(installed, 'runtime/node.exe')))
console.log('Isolated uninstall preserved unrelated files. No real shortcut or registry integration tested.')
