import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const server = (name: string) => JSON.stringify(pathToFileURL(join(import.meta.dirname, '../server', name)).href)

// Fixtures report life through heartbeat files next to the script and always
// expire by themselves. The test never signals a process it did not start.
const helper = `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require('node:fs')
const { spawn } = require('node:child_process')
const { join } = require('node:path')
const mode = readFileSync(join(__dirname, 'mode'), 'utf8')
const role = process.argv[2] === 'grandchild' ? 'grandchild' : 'helper'
if (role === 'helper') appendFileSync(join(__dirname, 'launches'), 'x')
if (mode === 'stubborn' || (mode === 'quiet' && role === 'grandchild')) process.on('SIGTERM', () => {})
if (role === 'helper' && mode !== 'direct' && mode !== 'stubborn')
  spawn(process.execPath, [__filename, 'grandchild'], { stdio: mode === 'quiet' ? 'ignore' : 'inherit' })
setInterval(() => appendFileSync(join(__dirname, role + '.beat'), '.'), 25)
setTimeout(() => process.exit(), 9000)
`

for (const [mode, roles] of [
  ['direct', ['helper']],
  ['wrapper', ['helper', 'grandchild']],
  ['stubborn', ['helper']],
  ['quiet', ['helper', 'grandchild']],
] as const) for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]] as const) {
  if (mode !== 'direct' && signal !== 'SIGTERM') continue
  // Windows cannot deliver these signals between processes. Test it in a guest.
  test('server exit on ' + signal + ' ends a ' + mode + ' helper and removes its folder', {
    skip: process.platform === 'win32',
  }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'shutdown-test-'))
    try {
      const bin = join(root, 'bin'), scratch = join(root, 'scratch')
      mkdirSync(bin)
      mkdirSync(scratch)
      writeFileSync(join(bin, 'mode'), mode)
      writeFileSync(join(bin, 'opencode'), helper, { mode: 0o755 })
      // A failed turn is retried once, like a fallback, to prove nothing new starts.
      const script = 'import { runLocal } from ' + server('runner.ts') + '\n' +
        'import { handleSignals } from ' + server('shutdown.ts') + '\n' +
        'handleSignals(() => {})\n' +
        'const run = () => runLocal("OpenCode", "synthetic", new AbortController().signal)\n' +
        'void run().catch(run).catch(() => {})\nsetTimeout(() => process.exit(2), 12000)\n'
      const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
        env: { ...process.env, TMPDIR: scratch, HOME: root,
          PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter) },
        stdio: 'ignore',
      })
      const size = (role: string) => {
        const file = join(bin, role + '.beat')
        return existsSync(file) ? readFileSync(file).length : 0
      }
      for (let i = 0; i < 120 && !roles.every(size); i++) await wait(50)
      assert.ok(roles.every(size), 'helpers started')
      const exit = once(child, 'exit')
      child.kill(signal)
      assert.deepEqual(await exit, [code, null])
      await wait(100)
      const before = roles.map(size)
      await wait(250)
      assert.deepEqual(roles.map(size), before, 'every helper process has stopped')
      assert.deepEqual(readdirSync(scratch), [], 'private folder removed')
      assert.equal(readFileSync(join(bin, 'launches'), 'utf8'), 'x', 'no new helper started')
    } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
  })
}

test('a helper still being prepared never launches once the server is stopping', {
  skip: process.platform === 'win32',
}, async () => {
  const root = mkdtempSync(join(tmpdir(), 'shutdown-test-'))
  try {
    const bin = join(root, 'bin'), scratch = join(root, 'scratch')
    mkdirSync(bin)
    mkdirSync(scratch)
    writeFileSync(join(bin, 'mode'), 'direct')
    writeFileSync(join(bin, 'opencode'), helper, { mode: 0o755 })
    const script = 'import { runLocal } from ' + server('runner.ts') + '\n' +
      'import { handleSignals } from ' + server('shutdown.ts') + '\n' +
      'handleSignals(() => {})\nsetTimeout(() => process.exit(2), 12000)\n' +
      'void runLocal("OpenCode", "synthetic", new AbortController().signal).catch(() => {})\n' +
      'process.emit("SIGTERM")\n'
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TMPDIR: scratch, HOME: root,
        PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter) },
      stdio: 'ignore',
    })
    assert.deepEqual(await once(child, 'exit'), [143, null])
    assert.equal(existsSync(join(bin, 'launches')), false, 'helper never launched')
    assert.deepEqual(readdirSync(scratch), [], 'private folder removed')
  } finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }) }
})

test('server exit also ends a running project test', {
  skip: process.platform === 'win32',
}, async () => {
  const root = mkdtempSync(join(tmpdir(), 'shutdown-test-'))
  let child: ReturnType<typeof spawn> | undefined
  try {
    // Node project tests may only touch their scratch folder and cannot spawn.
    const scratch = join(root, 'scratch'), folder = join(scratch, 'project')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'slow.test.cjs'), 'const { appendFileSync } = require("node:fs")\n' +
      'require("node:test")("slow", async () => {\n' +
      '  const beat = setInterval(() => appendFileSync(__dirname + "/beat", "."), 25)\n' +
      '  await new Promise(done => setTimeout(done, 9000))\n  clearInterval(beat)\n})\n')
    const script = 'import { runTests } from ' + server('projectTests.ts') + '\n' +
      'import { handleSignals } from ' + server('shutdown.ts') + '\n' +
      'handleSignals(() => {})\nsetTimeout(() => process.exit(2), 12000)\n' +
      'const work = { ...' + JSON.stringify({ root: folder, folder, scratch }) + ', base: new Map(), current: new Map() }\n' +
      'void runTests(work, "node", new AbortController().signal, () => {})\n'
    const env = { ...process.env }
    delete env.NODE_TEST_CONTEXT
    child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, stdio: 'ignore' })
    const file = join(folder, 'beat')
    const size = () => existsSync(file) ? readFileSync(file).length : 0
    for (let i = 0; i < 120 && !size(); i++) await wait(50)
    assert.ok(size(), 'project test started')
    const exit = once(child, 'exit')
    child.kill('SIGTERM')
    assert.deepEqual(await exit, [143, null])
    await wait(100)
    const before = size()
    await wait(250)
    assert.equal(size(), before, 'project test has stopped')
  } finally {
    child?.kill('SIGKILL')
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
