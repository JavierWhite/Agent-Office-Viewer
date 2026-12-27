import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { Dispatch, readPlan } from '../server/dispatch.ts'
import { answer, invocation, type Run } from '../server/runner.ts'
import { crew, leads, member, staffing } from '../src/data/crew.ts'
import { localModel, managerModel, tools, type OfficeState } from '../src/types/atlas.ts'

function plan(...names: string[]) {
  return JSON.stringify({
    title: 'Build a badge',
    assignments: names.map((name) => ({ name, brief: name + ' brief' })),
  })
}

function script(...responses: string[]) {
  const calls: { harness: string; input: string }[] = []
  const run: Run = async (harness, input) => {
    calls.push({ harness, input })
    const result = responses.shift()
    if (!result) throw new Error('Unexpected request')
    return result
  }
  return { calls, run }
}

test('the 25 teammates have distinct identities and local tools for their tier', () => {
  assert.equal(crew.length, 25)
  for (const key of ['id', 'avatar', 'voice', 'name'] as const) {
    assert.ok(crew.every((a) => a[key] !== undefined))
    assert.equal(new Set(crew.map((a) => a[key])).size, crew.length)
  }
  for (const a of crew) {
    assert.equal(a.modelType, 'local')
    assert.equal(a.model, localModel)
    assert.equal(a.harness, a.rank === 'ceo' ? 'Codex' : a.rank === 'lead' ? 'Claude Code' : 'OpenCode')
  }
})

test('Atlas delegates to selected leads and workers incorporate break-room advice before review', async () => {
  const { run, calls } = script(
    plan('Forge', 'Pixel'),
    plan('Nova'),
    plan('Luna'),
    'How do I size this?',
    'Use a 16px grid.',
    'A scalable component.',
    'What background?',
    'Use teal.',
    'A teal illustration.',
    'The badge is ready.',
  )
  const desk = new Dispatch(undefined, run)
  const meetings: string[][] = []
  const waiting: string[] = []
  const unsubscribe = desk.subscribe(() => {
    const current = staffing(desk.missions[0])
    const chat = current.filter((a) => a.chatting).map((a) => a.name)
    if (chat.length) meetings.push(chat)
    waiting.push(...current.filter((a) => a.status === 'waiting').map((a) => a.name))
  })
  const mission = await desk.start('Design and implement a badge', ['office:forge', 'office:pixel'])
  unsubscribe()
  assert.equal(mission.status, 'done')
  assert.deepEqual(
    mission.events.filter((e) => e.kind === 'assign').map((e) => [member(e.by)?.name, member(e.to)?.name]),
    [
      ['Atlas', 'Forge'],
      ['Atlas', 'Pixel'],
      ['Forge', 'Nova'],
      ['Pixel', 'Luna'],
    ],
  )
  assert.deepEqual(
    calls.map((c) => c.harness),
    ['Codex', 'Claude Code', 'Claude Code', ...Array<string>(6).fill('OpenCode'), 'Codex'],
  )
  assert.doesNotMatch(calls[0].input, /Fern/)
  assert.match(calls[1].input, /Forge brief/)
  assert.match(calls[3].input, /Nova brief/)
  assert.match(calls[4].input, /How do I size this/)
  assert.match(calls[5].input, /Use a 16px grid/)
  assert.match(calls[8].input, /Use teal/)
  assert.match(calls[9].input, /scalable component/)
  assert.match(calls[9].input, /teal illustration/)
  assert.ok(waiting.includes('Nova'))
  assert.ok(meetings.some((m) => m.includes('Nova') && m.includes('Byte')))
  assert.equal(mission.events.filter((e) => e.kind === 'chat').length, 4)
  assert.match(
    mission.events.at(-1)?.text ?? '',
    /^The badge is ready\.\n\nRecorded contributions\nNova submitted “A scalable component\.”\nLuna submitted “A teal illustration\.”$/,
  )
  assert.ok(staffing(mission).every((a) => a.status === 'idle' && !a.chatting))
})

test('invalid assignments cannot reach outsiders, substitute a different lead or leave the department', async () => {
  assert.equal(readPlan(plan('Forge'), leads, true), undefined)
  assert.deepEqual(
    readPlan(plan('forge', 'Forge', 'Unknown'), leads, false)?.jobs.map((j) => j.agent.name),
    ['Forge'],
  )
  const { run, calls } = script(plan('Pixel'), plan('Forge'), plan('Luna'), plan('External'))
  const desk = new Dispatch(undefined, run)
  await assert.rejects(desk.start('Task', ['office:nova']))
  const m = await desk.start('Task', ['office:forge'])
  assert.equal(m.status, 'failed')
  assert.deepEqual(
    calls.map((c) => c.harness),
    ['Codex', 'Codex', 'Claude Code', 'Claude Code'],
  )
  assert.deepEqual(
    m.events.filter((e) => e.kind === 'assign').map((e) => e.to),
    ['office:forge'],
  )
  assert.equal(staffing(m).find((a) => a.name === 'Forge')?.status, 'error')
  assert.equal(desk.busy, false)
})

test('failed runs do not forward CLI diagnostics or start more work', async () => {
  const desk = new Dispatch(undefined, async () => {
    throw new Error('private log text')
  })
  const mission = await desk.start('Synthetic task')
  assert.equal(mission.status, 'failed')
  assert.equal(mission.events.at(-1)?.kind, 'issue')
  assert.doesNotMatch(JSON.stringify(mission), /private log/)
})

test('missing information leaves a visible blocker instead of a fabricated result', async () => {
  const { run } = script(
    plan('Forge'),
    plan('Nova'),
    'Which color?',
    'Look for a palette.',
    'BLOCKED: Missing palette.',
    'Ask for the original palette.',
    'BLOCKED: Missing palette.',
  )
  const desk = new Dispatch(undefined, run)
  const m = await desk.start('Use the exact palette from the missing attachment.')
  assert.equal(m.status, 'blocked')
  assert.equal(m.events.at(-1)?.kind, 'issue')
  assert.match(m.events.at(-1)?.text ?? '', /palette/i)
  assert.ok(!m.events.some((e) => e.kind === 'result'))
  assert.equal(staffing(m).find((a) => a.name === 'Nova')?.status, 'error')
  assert.equal(desk.busy, false)
})

test('public history survives a restart and excludes original task text and credentials', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'atlas-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const task = 'Private synthetic request for a badge'
  const { run } = script(
    plan('Forge'),
    plan('Nova'),
    'Which size?',
    '16px',
    task,
    'Sample sk-' + '1234567890abcdefghijklmnop',
  )
  const mission = await new Dispatch(root, run).start(task)
  assert.equal(mission.status, 'done')
  const file = join(root, 'history.json')
  assert.doesNotMatch(readFileSync(file, 'utf8'), /Private synthetic|1234567890/)
  const restored = new Dispatch(root, run)
  assert.equal(restored.missions[0].id, mission.id)
  assert.equal(restored.missions[0].events.at(-1)?.kind, 'result')
  const hidden = ['password', 'synthetic-recovery-marker'].join('=')
  writeFileSync(file, JSON.stringify([{ ...mission, title: hidden, events: mission.events.map(e => ({...e, text: hidden})) }]))
  const sanitized = new Dispatch(root, run)
  assert.doesNotMatch(JSON.stringify(sanitized.missions), /synthetic-recovery-marker/)
  assert.equal(sanitized.missions[0].title, '[redacted]')
  writeFileSync(file, JSON.stringify([{ ...mission, status: 'running', active: 'office:nova' }]))
  const interrupted = new Dispatch(root, run)
  assert.equal(interrupted.missions[0].status, 'failed')
  assert.equal(interrupted.missions[0].events.at(-1)?.kind, 'issue')
  assert.equal(interrupted.busy, false)
})

test('runner keeps harnesses on local Ollama and extracts only final public text', () => {
  for (const tool of tools) {
    const { args, env } = invocation(tool, 'fixture')
    assert.ok(args.some((a) => a.includes(localModel)))
    assert.equal(env.OLLAMA_HOST, '127.0.0.1:11434')
    assert.equal(env.OPENAI_API_KEY, undefined)
    assert.equal(env.ANTHROPIC_API_KEY, undefined)
    const base = 'http://127.0.0.1:11434'
    if (tool === 'Codex') {
      assert.ok(args.includes('--oss'))
      assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only')
      assert.equal(env.CODEX_OSS_BASE_URL, base + '/v1')
    } else if (tool === 'Claude Code') {
      assert.equal(args[args.indexOf('--tools') + 1], '')
      assert.equal(env.ANTHROPIC_BASE_URL, base)
    } else {
      const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT ?? '{}')
      assert.equal(config.provider.office.options.baseURL, base + '/v1')
      assert.deepEqual(config.enabled_providers, ['office'])
      assert.equal(config.permission['*'], 'deny')
    }
  }
  const codex = [
    { type: 'reasoning', text: 'hidden' },
    { type: 'tool_call', arguments: 'private' },
    { type: 'agent_message', text: '<think>private</think> final' },
  ]
  assert.equal(
    answer('Codex', codex.map((item) => JSON.stringify({ type: 'item.completed', item })).join('\n')),
    'final',
  )
  assert.equal(answer('Claude Code', JSON.stringify({ result: 'final', extra: 'hidden' })), 'final')
  assert.equal(answer('Claude Code', JSON.stringify({ is_error: true, result: 'private' })), '')
  const open = ['tool_use', 'reasoning', 'text'].map((type) => JSON.stringify({ type, part: { text: type } }))
  assert.equal(answer('OpenCode', open.join('\n')), 'text')
})

async function localApi(t: TestContext, desk: Dispatch, probe: () => Promise<string | undefined>) {
  const api = createApi(() => desk, probe)
  const server = createServer((req, res) => void api(req, res, () => res.writeHead(404).end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  const headers = { origin, 'X-Agent-Office': '1', 'Content-Type': 'application/json' }
  const url = origin + '/api/atlas'
  const post = (data: unknown, overrides: Record<string, string> = {}) =>
    fetch(url, { method: 'POST', headers: { ...headers, ...overrides }, body: JSON.stringify(data) })
  return { url, headers, post }
}

test('API rejects cross-origin posts, malformed assignments and unavailable local models', async (t) => {
  const { run, calls } = script()
  const { url, headers, post } = await localApi(
    t,
    new Dispatch(undefined, run),
    async () => 'Ollama unavailable.',
  )
  const task = { task: 'Create a badge' }
  assert.equal((await fetch(url)).status, 403)
  assert.equal((await fetch(url + '/unknown', { headers })).status, 404)
  assert.equal((await post(task, { origin: 'https://example.invalid' })).status, 403)
  assert.equal((await post(task, { origin: '' })).status, 403)
  assert.equal((await post(task, { 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await post(task, { 'Content-Type': 'text/plain' })).status, 405)
  assert.equal((await post({ task: '   ' })).status, 400)
  assert.equal((await post({ task: 'x'.repeat(6001) })).status, 400)
  assert.equal((await post({ ...task, leads: ['office:nova'] })).status, 400)
  assert.equal((await post({ ...task, leads: ['office:forge', 'office:forge'] })).status, 400)
  assert.equal((await post(task)).status, 503)
  assert.equal(calls.length, 0)
})

test(
  'live feed reports the active task, rejects overlapping requests and supports cancellation',
  { timeout: 5000 },
  async (t) => {
    const run: Run = async (_tool, _input, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('Cancelled')), { once: true })
      })
    const desk = new Dispatch(undefined, run)
    const { url, headers, post } = await localApi(t, desk, async () => undefined)
    const stream = await fetch(url, { headers: { ...headers, Accept: 'application/x-ndjson' } })
    assert.ok(stream.body)
    const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    async function read(): Promise<OfficeState> {
      while (!buffer.includes('\n')) {
        const { value, done } = await reader.read()
        assert.ok(!done, 'The event stream closed early')
        buffer += value
      }
      const end = buffer.indexOf('\n')
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + 1)
      return JSON.parse(line)
    }
    assert.equal((await read()).missions.length, 0)
    const task = { task: 'Synthetic cancellation' }
    const start = await post(task)
    assert.equal(start.status, 202)
    const { id } = await start.json()
    const current = (await read()).missions[0]
    assert.equal(current.id, id)
    assert.equal(current.active, 'office:atlas')
    assert.equal((await post(task)).status, 409)
    assert.equal((await post({ cancel: 'another' })).status, 409)
    assert.equal(desk.busy, true)
    assert.equal((await post({ cancel: id })).status, 200)
    assert.equal((await read()).missions[0].status, 'cancelled')
    assert.equal(desk.busy, false)
    assert.equal(desk.missions[0].status, 'cancelled')
    assert.equal(desk.missions[0].events.at(-1)?.kind, 'stop')
    await reader.cancel()
  },
)
test('a worker takes a blocker to their own lead, applies the suggestion and completes the job', async () => {
  const { run, calls } = script(
    plan('Forge'),
    plan('Byte'),
    'Question',
    'Advice',
    'BLOCKED: Need a format',
    'Use SVG',
    'Finished SVG',
    'Final',
  )
  const m = await new Dispatch(undefined, run).start('Draw a small icon')
  assert.equal(m.status, 'done')
  assert.equal(calls[5].harness, 'Claude Code')
  assert.match(calls[6].input, /Use SVG/)
  assert.equal(m.events.filter((e) => e.kind === 'chat').length, 4)
})
test('full team mode sends all six leads and 18 workers distinct assignments', async () => {
  const replies = [plan(...leads.map((a) => a.name))]
  for (const lead of leads)
    replies.push(plan(...crew.filter((a) => a.parentAgentId === lead.id).map((a) => a.name)))
  for (let i = 0; i < 18; i++) replies.push('Concern', 'Tip', 'Work ' + i)
  const { run } = script(...replies, 'Review')
  const mission = await new Dispatch(undefined, run).start('Prepare a launch', [], true)
  assert.equal(mission.status, 'done')
  assert.equal(new Set(mission.events.filter((e) => e.kind === 'assign').map((e) => e.to)).size, 24)
  assert.equal(mission.events.filter((e) => e.kind === 'work').length, 18)
})
test('Atlas can use GPT-6 via signed-in Codex while chosen local models stay in Ollama', () => {
  const gpt = { model: managerModel, effort: 'high' } as const
  const hosted = invocation('Codex', 'temp', gpt)
  assert.ok(!hosted.args.includes('--oss'))
  assert.equal(hosted.args[hosted.args.indexOf('--model') + 1], managerModel)
  assert.equal(hosted.args[hosted.args.indexOf('--effort') + 1], 'high')
  assert.ok(hosted.args.includes('--no-read-memories'))
  assert.ok(hosted.args.includes('--ephemeral'))
  assert.equal(hosted.env.CODEX_OSS_BASE_URL, undefined)
  assert.throws(() => invocation('OpenCode', 'temp', gpt))
  assert.throws(() => invocation('Claude Code', 'temp', { model: 'remote-alias', effort: 'low' }))
  const route = { model: 'gemma4:latest', effort: 'medium' } as const
  const local = invocation('OpenCode', 'temp', route)
  assert.ok(local.args.includes('office/gemma4:latest'))
  assert.ok(local.args.includes('--title'))
  assert.deepEqual(JSON.parse(local.env.OPENCODE_CONFIG_CONTENT!).enabled_providers, ['office'])
  assert.ok(invocation('Claude Code', 'temp', route).args.includes(route.model))
})
