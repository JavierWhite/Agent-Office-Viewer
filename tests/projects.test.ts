import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createApi } from '../server/api.ts'
import { writable } from '../server/projectFiles.ts'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import type { Run } from '../server/runner.ts'

const source = 'module.exports = (a, b) => a - b\n'
const fixed = 'module.exports = (a, b) => a + b\n'
const fix = { path: 'sum.js', before: source, after: fixed }
const docs = { path: 'README.md', before: '', after: 'Adds two numbers.\n' }

function fixture(t: TestContext, edits = [fix, docs]) {
  const root = mkdtempSync(join(tmpdir(), 'atlas-project-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const project = join(root, 'calculator')
  const history = join(root, 'history')
  mkdirSync(project)
  const file = (path: string) => join(project, path)
  const read = (path: string) => readFileSync(file(path), 'utf8')
  writeFileSync(file('sum.js'), source)

  const assign = (name: string) =>
    JSON.stringify({ title: 'Fix addition', assignments: [{ name, brief: 'Fix addition in sum.js.' }] })
  const responses = [
    assign('Forge'),
    assign('Nova'),
    'How should I check this?',
    'Try adding two distinct positive numbers.',
    JSON.stringify({ summary: 'Checked the addition function.', edits }),
    'Team review complete.',
  ]
  const inputs: string[] = []
  const run: Run = async (_tool, input) => {
    inputs.push(input)
    const response = responses.shift()
    if (!response) throw new Error('Unexpected extra call')
    return response
  }
  const reopen = () => new Dispatch(history, run)
  const desk = reopen()
  const start = (test: 'none' | 'node' = 'none') =>
    desk.start('Check sum.js and fix the addition function.', ['office:forge'], false, {
      path: project,
      test,
    })
  return { root, project, desk, reopen, inputs, start, file, read }
}

test('project edits stay pending until approval and can be reviewed after restarting Atlas', async (t) => {
  const { project, start, reopen, inputs, file, read } = fixture(t)
  const mission = await start()
  assert.equal(mission.status, 'review')
  assert.equal(mission.project?.name, 'calculator')
  assert.equal(mission.project?.test, 'none')
  assert.ok(mission.project && mission.project.count > 0)
  assert.ok(
    inputs.some((input) => input.includes('a - b')),
    'The worker must receive project context',
  )
  assert.equal(read('sum.js'), source)
  assert.equal(existsSync(file('README.md')), false)

  const restored = reopen()
  const review = restored.review(mission.id)
  assert.equal(realpathSync.native(review.path), realpathSync.native(project))
  assert.ok(review.token)
  assert.equal(review.files.length, 2)
  const sum = review.files.find((f) => f.path === 'sum.js')
  const readme = review.files.find((f) => f.path === 'README.md')
  assert.equal(sum?.before, source)
  assert.equal(sum?.after, fixed)
  assert.equal(readme?.before, null)
  assert.equal(readme?.after, docs.after)
  assert.throws(() => restored.decide(mission.id, review.token + '-stale', 'apply'))
  assert.equal(read('sum.js'), source)
  assert.equal(existsSync(file('README.md')), false)
  restored.decide(mission.id, review.token, 'apply')
  assert.equal(read('sum.js'), fixed)
  assert.equal(read('README.md'), docs.after)
  assert.equal(reopen().missions[0].status, 'applied')
  assert.throws(() => restored.decide(mission.id, review.token, 'apply'))
})

test('rejecting a proposal permanently discards the right to apply it', async (t) => {
  const { desk, start, reopen, read, file } = fixture(t)
  const { id } = await start()
  const { token } = desk.review(id)
  desk.decide(id, token, 'reject')
  const restored = reopen()
  assert.equal(restored.missions[0].status, 'rejected')
  assert.throws(() => restored.decide(id, token, 'apply'))
  assert.equal(read('sum.js'), source)
  assert.equal(existsSync(file('README.md')), false)
})

test('a conflict on the second edit prevents every write, including the first file', async (t) => {
  const { desk, start, read, file } = fixture(t, [docs, fix])
  const { id } = await start()
  const { token } = desk.review(id)
  writeFileSync(file('sum.js'), 'A concurrent edit.\n')
  assert.throws(() => desk.decide(id, token, 'apply'))
  assert.equal(read('sum.js'), 'A concurrent edit.\n')
  assert.equal(existsSync(file('README.md')), false)
})

test('a new file created during review is never overwritten by the pending proposal', async (t) => {
  const { desk, start, read, file } = fixture(t)
  const { id } = await start()
  const { token } = desk.review(id)
  writeFileSync(file('README.md'), 'User notes.\n')
  assert.throws(() => desk.decide(id, token, 'apply'))
  assert.equal(read('sum.js'), source)
  assert.equal(read('README.md'), 'User notes.\n')
})

test('a project answer without edits requires no approval', async (t) => {
  const { start, read } = fixture(t, [])
  assert.equal((await start()).status, 'done')
  assert.equal(read('sum.js'), source)
})

for (const path of ['../escape.js', '.env', 'sum.js']) {
  test('a create-only edit cannot target ' + path, async (t) => {
    const { start, inputs, file, read } = fixture(t, [{ ...docs, path }])
    const privateValue = 'PROJECT_TOKEN=fixture-only-private-value'
    writeFileSync(file('.env'), privateValue)
    const mission = await start()
    assert.notEqual(mission.status, 'review')
    assert.doesNotMatch(JSON.stringify([mission, inputs]), /fixture-only-private-value/)
    assert.equal(read('.env'), privateValue)
    assert.equal(read('sum.js'), source)
    assert.equal(existsSync(file('../escape.js')), false)
  })
}

test('node --test sees the proposed code, but its side effects do not enter the approved change', async (t) => {
  const { desk, start, read, file } = fixture(t, [fix])
  writeFileSync(file('notes.md'), 'Original notes.\n')
  writeFileSync(
    file('sum.test.js'),
    [
      "const test = require('node:test')",
      "const assert = require('node:assert/strict')",
      "const fs = require('node:fs')",
      "test('addition', () => {",
      "  assert.equal(require('./sum.js')(2, 3), 5)",
      "  fs.writeFileSync('notes.md', 'Transient test write')",
      "  fs.writeFileSync('generated.txt', 'Transient test output')",
      '})',
    ].join('\n'),
  )
  const mission = await start('node')
  assert.equal(mission.project?.result?.status, 'passed')
  assert.equal(mission.status, 'review')
  assert.equal(read('sum.js'), source)
  const { files, token } = desk.review(mission.id)
  assert.deepEqual(
    files.map((f) => f.path),
    ['sum.js'],
  )
  desk.decide(mission.id, token, 'apply')
  assert.equal(read('sum.js'), fixed)
  assert.equal(read('notes.md'), 'Original notes.\n')
  assert.equal(existsSync(file('generated.txt')), false)
})

test('a failing node test is reported without touching the source project', async (t) => {
  const { start, read, file } = fixture(t, [fix])
  writeFileSync(file('sum.test.js'), "require('node:test')('fails', () => { throw new Error('fixture') })")
  const mission = await start('node')
  assert.equal(mission.project?.result?.status, 'failed')
  assert.equal(read('sum.js'), source)
})

test('node projects with no tests report an empty run instead of a pass', async (t) => {
  const { start, read } = fixture(t, [fix])
  const mission = await start('node')
  assert.equal(mission.project?.result?.status, 'empty')
  assert.equal(read('sum.js'), source)
})
test('review previews are read-only until the final proposal and never enter the feed', async (t) => {
  const { desk, start, read } = fixture(t)
  let watched = 0
  desk.subscribe(() => {
    const m = desk.missions[0]
    if (m.status !== 'running' || !m.project?.count) return
    const preview = desk.review(m.id)
    assert.equal(preview.token, '')
    assert.throws(() => desk.decide(m.id, preview.token, 'apply'))
    assert.equal(read('sum.js'), source)
    watched++
  })
  const m = await start()
  assert.ok(watched)
  const { token } = desk.review(m.id)
  assert.ok(token)
  assert.ok(!JSON.stringify(m).includes(token))
  assert.ok(!JSON.stringify(m).includes('module.exports'))
  await assert.rejects(desk.start('More work'))
})

test('restricted paths and alternate streams cannot be proposed', () => {
  for (const path of [
    '.git/config',
    'x/../foo',
    'C:/test.txt',
    '/etc/passwd',
    'd\\file',
    'safe.js:stream',
    'foo. /file',
    'CON.log',
    'src/aux.ts',
    'file~1.txt',
    'node_modules/name/a.js',
    'cert.pem',
    '.env.local',
    'folder/.ssh/key',
    'src/\u202Etxt.js',
    'pnpm-lock.yaml',
  ]) {
    assert.equal(writable(path), false, path)
  }
  assert.ok(writable('scripts/home page.tsx'))
})

test('rejects a newly linked ancestor without writing to either location', async (t) => {
  const { root, desk, start, file, read } = fixture(t, [fix, { ...docs, path: 'guide/start.md' }])
  const { id } = await start()
  const external = join(root, 'outside')
  mkdirSync(external)
  try {
    symlinkSync(external, file('guide'), process.platform === 'win32' ? 'junction' : 'dir')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e
    t.skip('This environment does not permit creating test links.')
    return
  }
  assert.throws(() => desk.decide(id, desk.review(id).token, 'apply'))
  assert.equal(existsSync(join(external, 'start.md')), false)
  assert.equal(read('sum.js'), source)
})

test('preserves CRLF, dirty source text and separate edits on approval', async (t) => {
  const { desk, start, file, read } = fixture(t)
  writeFileSync(file('sum.js'), '// existing work\r\n' + source.replace('\n', '\r\n'))
  const { id } = await start()
  writeFileSync(file('other.js'), 'unrelated')
  const { token } = desk.review(id)
  desk.decide(id, token, 'apply')
  assert.equal(read('sum.js'), '// existing work\r\n' + fixed.replace('\n', '\r\n'))
  assert.equal(read('other.js'), 'unrelated')
})

test('the local project API enforces origin, runner selection and proposal identity', async (t) => {
  const { desk, project, read } = fixture(t)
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
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const origin = 'http://127.0.0.1:' + addr.port
  const post = (data: unknown, route = 'project', from = origin) =>
    fetch(origin + '/api/' + route, {
      headers: { origin: from, 'Content-Type': 'application/json', 'X-Agent-Office': '1' },
      method: 'POST',
      body: JSON.stringify(data),
    })
  const inspect = { action: 'inspect', path: project }
  assert.equal((await post(inspect, 'project', 'https://example.invalid')).status, 403)
  assert.equal((await post({ action: 'inspect', path: '.' })).status, 409)
  const info = await (await post(inspect)).json()
  assert.ok(info.tests.some((item: { id: string }) => item.id === 'node'))
  const { workflow } = await (await post({ action: 'overview', path: project })).json()
  const approval = { mode: 'default', revision: workflow.revision, approved: true }
  const task = { task: 'Fix addition in sum.js', leads: ['office:forge'], project: { path: project, test: 'none' } }
  assert.equal((await post(task, 'atlas')).status, 409)
  const config = join(project, 'AGENT.md')
  writeFileSync(config, 'Use strict TypeScript. Do not add new dependencies.')
  assert.equal((await post({ ...task, workflow: approval }, 'atlas')).status, 409)
  const refreshed = await (await post({ action: 'overview', path: project })).json()
  assert.deepEqual(refreshed.workflow.files, [{ name: 'AGENT.md', status: 'detected' }])
  approval.revision = refreshed.workflow.revision
  const send = (test: string) =>
    post(
      { task: 'Fix addition in sum.js', leads: ['office:forge'], project: { path: project, test }, workflow: approval },
      'atlas',
    )
  assert.equal((await send('arbitrary command')).status, 409)
  assert.equal(desk.missions.length, 0)
  const done = new Promise<void>((resolve) =>
    desk.subscribe(() => {
      if (!desk.busy) resolve()
    }),
  )
  const response = await send('none')
  assert.equal(response.status, 202)
  const { id } = await response.json()
  await done
  const review = await (await post({ action: 'review', id })).json()
  assert.ok(review.token)
  assert.equal((await send('none')).status, 409)
  assert.equal((await post({ action: 'apply', token: 'synthetic-invalid', id })).status, 409)
  assert.equal(read('sum.js'), source)
  const { token } = review
  const decision = { action: 'apply', token, id, files: [{ path: 'sum.js', after: 'other' }] }
  writeFileSync(config, 'Ask before applying.')
  assert.equal((await (await post({ action: 'review', id })).json()).workflowChanged, true)
  assert.equal((await post(decision)).status, 409)
  assert.equal(read('sum.js'), source)
  writeFileSync(config, 'Use strict TypeScript. Do not add new dependencies.')
  assert.equal((await post(decision)).status, 200)
  assert.equal(read('AGENT.md'), 'Use strict TypeScript. Do not add new dependencies.')
  assert.equal(read('sum.js'), fixed)
  assert.equal((await post(decision)).status, 409)
})
test('a second worker can add a real test for the first worker’s staged implementation', async (t) => {
  const { project, file, read } = fixture(t)
  const assign = (...names: string[]) =>
    JSON.stringify({
      title: 'Fix with regression test',
      assignments: names.map((name) => ({ name, brief: 'Check sum.js' })),
    })
  const responses = [
    assign('Forge', 'Fern'),
    assign('Byte'),
    assign('Ruby'),
    'Question',
    'Advice',
    JSON.stringify({ summary: 'Fixed sum.', edits: [fix] }),
    'Question',
    'Advice',
    JSON.stringify({
      summary: 'Added a check.',
      edits: [
        {
          path: 'tests/add.test.js',
          before: '',
          after:
            "require('node:test')('regression',()=>require('node:assert/strict').equal(require('../sum')(1,3),4))\n",
        },
      ],
    }),
    'Ready for review.',
  ]
  let sawChange = false
  const desk = new Dispatch(undefined, async (_, input) => {
    if (input.includes('You are Ruby,') && input.includes('Current files:'))
      sawChange = input.includes('a + b')
    return responses.shift()!
  })
  const mission = await desk.start(
    'Fix sum and add a regression test',
    ['office:forge', 'office:fern'],
    false,
    { path: project, test: 'node' },
  )
  assert.equal(mission.status, 'review')
  assert.ok(sawChange)
  assert.equal(mission.project?.result?.status, 'passed')
  assert.equal(mission.events.find((e) => e.kind === 'test')?.by, 'office:ruby')
  assert.equal(read('sum.js'), source)
  assert.equal(existsSync(file('tests/add.test.js')), false)
  const review = desk.review(mission.id)
  assert.equal(review.files.length, 2)
  desk.decide(mission.id, review.token, 'apply')
  assert.equal(read('sum.js'), fixed)
  assert.match(read('tests/add.test.js'), /regression/)
})

test('a cancelled project task discards its live edits', async (t) => {
  const { desk, start, read } = fixture(t, [fix])
  desk.subscribe(() => {
    const m = desk.missions[0]
    if (m.project?.count && m.status === 'running') desk.cancel(m.id)
  })
  const m = await start()
  assert.equal(m.status, 'cancelled')
  assert.throws(() => desk.review(m.id))
  assert.equal(read('sum.js'), source)
})
