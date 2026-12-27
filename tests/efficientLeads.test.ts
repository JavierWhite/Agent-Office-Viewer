import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { efficientLeadModel, invocation, LocalTaskError, runLocal } from '../server/runner.ts'
import { usageDirectory } from '../server/usageEvents.ts'
import { configureCrew, crew, staffing } from '../src/data/crew.ts'
import { localModel, managerModel, type AgentProfile } from '../src/types/atlas.ts'

const forge = 'office:forge'
const small = 'gemma4:latest'
const qwen = { name: localModel, details: { parameter_size: '9.7B' } }
const gemma = { name: small, details: { parameter_size: '7.5B' } }
const tags = 'http://127.0.0.1:11434/api/tags'
const plan = (...names: string[]) => JSON.stringify({
  assignments: names.map(name => ({ name, brief: 'Check the label.' })),
})
const start = (desk: Dispatch) => desk.start('Synthetic request', [forge], false, undefined, false, undefined, false, true)

function inventory(t: TestContext) {
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [gemma, qwen] }))
}

test('the optional model must be offline, unambiguous and smaller by parameter count', async t => {
  let models: unknown[] = [qwen, gemma]
  const probe = t.mock.method(globalThis, 'fetch', async () => Response.json({ models }))
  const signal = new AbortController().signal
  assert.equal(await efficientLeadModel(signal), small)
  for (models of [
    [], [qwen], [gemma], [qwen, gemma, gemma], [qwen, { ...gemma, remote_model: 'alias' }],
    [qwen, { ...gemma, remote_host: 'outside' }], [qwen, { ...gemma, name: 'custom:small' }],
    ...[undefined, '0B', '9.7B', '27B', 'unknown'].map(parameter_size =>
      [qwen, { ...gemma, details: { parameter_size } }]),
  ]) assert.equal(await efficientLeadModel(signal), localModel)
  for (const { arguments: [url, options] } of probe.mock.calls) {
    assert.equal(url, tags)
    assert.equal(options?.redirect, 'error')
  }
  probe.mock.mockImplementation(async () => { throw new Error('offline') })
  assert.equal(await efficientLeadModel(signal), localModel)
  await assert.rejects(efficientLeadModel(AbortSignal.abort()), { name: 'AbortError' })
})

test('routine Claude decisions use the selected model, isolated tools and a low output budget', () => {
  const route = { model: small, effort: 'low' } as const
  const { args, env } = invocation('Claude Code', 'test', route, true)
  assert.equal(args[args.indexOf('--model') + 1], small)
  assert.equal(args[args.indexOf('--effort') + 1], 'low')
  assert.equal(args[args.indexOf('--tools') + 1], '')
  assert.ok(args.includes('--strict-mcp-config'))
  assert.equal(env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:11434')
  assert.equal(env.MAX_THINKING_TOKENS, '0')
  assert.equal(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, '1024')
  const normal = invocation('Claude Code', 'test', route)
  assert.equal(normal.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, undefined)
  assert.ok(!normal.args.includes('--effort'))
})

test('a replaced compact tag or remote fallback cannot start loading after selection', async t => {
  let models: unknown[] = [gemma, qwen]
  const probe = t.mock.method(globalThis, 'fetch', async () => Response.json({ models }))
  const signal = new AbortController().signal
  const model = await efficientLeadModel(signal)
  assert.equal(model, small)
  models = [{ ...gemma, details: { parameter_size: '27B' } }, qwen]
  await assert.rejects(runLocal('Claude Code', 'Synthetic', signal, { model, effort: 'low' }, undefined, true),
    /unavailable locally/)
  models = [gemma, { ...qwen, remote_model: 'alias' }]
  await assert.rejects(runLocal('Claude Code', 'Synthetic', signal, { model: localModel, effort: 'medium' }),
    /unavailable locally/)
  assert.deepEqual(probe.mock.calls.map(call => call.arguments[0]), [tags, tags, tags])
})

test('only automatic leads change model, including a blocker after a management round', async t => {
  const probe = inventory(t)
  const replies = [plan('Forge'), 'Check size.', plan('Nova'), 'Size?', 'Try 16.', 'BLOCKED: color?',
    'Use blue.', 'Finished.', 'Reviewed.']
  const actual: string[] = []
  const desk: Dispatch = new Dispatch(undefined, async (tool, _task, _signal, allocation, report, quick) => {
    const mission = desk.missions[0]
    const agent = staffing(mission).find(a => a.id === mission.active)!
    const lead = agent.id === forge
    assert.equal(!!quick, lead)
    assert.equal(agent.model, lead ? small : localModel)
    assert.equal(agent.modelType, 'local')
    assert.equal(tool, agent.harness)
    assert.deepEqual(allocation, lead ? { model: small, effort: 'low' } : undefined)
    report?.('generating')
    actual.push(desk.localRuns[0].model)
    return replies.shift()!
  })
  const mission = await desk.start('Synthetic', [forge], false, undefined, false, undefined, true, true)
  assert.equal(mission.status, 'done')
  assert.deepEqual(actual, [localModel, localModel, small, localModel, localModel, localModel, small, localModel, localModel])
  assert.equal(probe.mock.callCount(), 1)
  assert.deepEqual(desk.localRuns, [])
})

test('missing opt-in, pinned local profiles, other harnesses and hosted allocations retain their routes', async t => {
  const probe = inventory(t)
  t.after(() => configureCrew({ additions: [], removed: [] }))
  const base: AgentProfile = { role: 'Team Lead', skills: [], harness: 'Claude Code', deployment: 'local', model: localModel }
  for (const mode of ['off', 'fixed', 'custom', 'hosted']) {
    const hosted = mode === 'hosted'
    const routes = Object.fromEntries(crew.map(a => [a.name, [localModel, 'high']]))
    const replies = [hosted ? JSON.stringify({ ...JSON.parse(plan('Forge')), routes }) : plan('Forge'),
      plan('Nova'), 'Size?', '16.', 'Done.', 'Review.']
    const desk: Dispatch = new Dispatch(undefined, async (tool, _input, _signal, allocation, _report, quick) => {
      assert.ok(!quick)
      const id = desk.missions[0].active
      assert.equal(allocation?.model ?? localModel, hosted && id === 'office:atlas' ? managerModel : localModel)
      if (id === forge) {
        assert.equal(tool, mode === 'custom' ? 'OpenCode' : 'Claude Code')
        if (hosted) assert.equal(allocation?.effort, 'high')
      }
      return replies.shift()!
    })
    if (mode === 'fixed' || mode === 'custom') desk.changeRoster({
      action: 'profile', id: forge, expected: null,
      profile: mode === 'fixed' ? base : { ...base, harness: 'OpenCode', deployment: 'auto' },
    })
    const mission = await desk.start('Synthetic', [forge], false, undefined, false,
      hosted ? [localModel, small] : undefined, false, mode !== 'off')
    assert.equal(mission.status, 'done', mode)
  }
  assert.equal(probe.mock.callCount(), 0)
})

test('a failed or invalid short plan gets one default-model attempt and never leaks the failure', async t => {
  inventory(t)
  for (const failure of ['malformed private output', new LocalTaskError('private diagnostic')]) {
    const models: string[] = []
    const desk = new Dispatch(undefined, async (tool, _input, _signal, route, report, quick) => {
      if (tool === 'Codex') return plan('Forge')
      if (tool === 'OpenCode') return 'Ready.'
      report?.('generating')
      models.push(desk.localRuns[0].model)
      assert.equal(route?.model, models.at(-1))
      if (quick) {
        if (failure instanceof Error) throw failure
        return failure
      }
      return plan('Nova')
    })
    const mission = await start(desk)
    assert.equal(mission.status, 'done')
    assert.deepEqual(models, [small, localModel])
    assert.equal(mission.allocations?.[forge].model, localModel)
    assert.doesNotMatch(JSON.stringify(mission), /private/)
  }
})

test('unavailable compact models leave the selected harness on its local default', async t => {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ models: [qwen, { ...gemma, remote_host: 'outside' }] }))
  const replies = [plan('Forge'), plan('Nova'), 'Question?', 'Tip.', 'Done.', 'Review.']
  const desk: Dispatch = new Dispatch(undefined, async (tool, _input, _signal, route, report, quick) => {
    assert.ok(!quick)
    assert.equal(route?.model ?? localModel, localModel)
    report?.('generating')
    assert.equal(desk.localRuns[0].model, localModel)
    if (replies.length === 5) assert.equal(tool, 'Claude Code')
    return replies.shift()!
  })
  assert.equal((await start(desk)).status, 'done')
})

test('a malformed swarm blocker reply falls back once before allowing a worker retry', async t => {
  inventory(t)
  const help: string[] = []
  let attempts = 0
  const desk = new Dispatch(undefined, async (tool, input, _signal, route) => {
    if (input.includes('Available people: ')) {
      const options = input.split('Available people: ')[1]
      return plan(...crew.filter(a => options.includes(a.name + ' (')).map(a => a.name))
    }
    if (tool === 'Claude Code') {
      help.push(route!.model)
      return help.length === 1 ? 'unverified advice' : 'READY: use blue'
    }
    if (input.startsWith('You are Nova,') && !attempts++) return 'BLOCKED: need a color'
    return 'Done.'
  })
  const mission = await desk.start('Synthetic', [], false, undefined, true, undefined, false, true)
  assert.equal(mission.status, 'done')
  assert.deepEqual(help, [small, localModel])
  assert.equal(attempts, 2)
  assert.doesNotMatch(JSON.stringify(mission), /unverified advice/)
})

test('retry keeps the opt-in, and cancelling the next small call prevents fallback', async t => {
  inventory(t)
  let attempts = 0
  const desk = new Dispatch(undefined, async (tool, _input, _signal, _route, _report, quick) => {
    if (!attempts++) throw new LocalTaskError('Synthetic interruption')
    if (tool === 'Codex') return plan('Forge')
    assert.ok(quick)
    desk.cancel(desk.missions[0].id)
    throw new LocalTaskError('Interrupted')
  })
  const first = await start(desk)
  assert.equal(first.status, 'failed')
  assert.equal((await desk.retryLocal(first.id)).status, 'cancelled')
  assert.equal(attempts, 3)
})

test('isolated CLI usage records preserve both model labels and only numeric counters', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'office-quick-leads-'))
  const before = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = dir
  t.after(() => {
    if (before === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = before
    rmSync(dir, { recursive: true, force: true })
  })
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    Response.json(url === tags ? { models: [gemma, qwen] } : { done: true }))
  const spawn = t.mock.method(childProcess, 'spawn', () => {
    const proc = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
    queueMicrotask(() => {
      proc.emit('spawn')
      proc.stdout.write(JSON.stringify({ result: 'synthetic reply', usage: { input_tokens: 100, output_tokens: 12 } }))
      proc.emit('close', 0, null)
    })
    return proc
  })
  syncBuiltinESMExports()
  t.after(() => { spawn.mock.restore(); syncBuiltinESMExports() })
  for (const model of [small, localModel]) {
    const route = { model, effort: model === small ? 'low' : 'medium' } as const
    await runLocal('Claude Code', 'synthetic request', new AbortController().signal, route, undefined, model === small)
  }
  const ledger = readdirSync(usageDirectory()).sort().map(file => readFileSync(join(usageDirectory(), file), 'utf8')).join('')
  assert.doesNotMatch(ledger, /synthetic/)
  assert.deepEqual(ledger.trim().split('\n').map(line => {
    const event = JSON.parse(line)
    return [event.harness, event.model, event.local, event.cost, event.input, event.output]
  }), [small, localModel].map(model => ['Claude Code', model, true, 0, 100, 12]))
})
