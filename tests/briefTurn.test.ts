import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { invocation, runLocal } from '../server/runner.ts'
import { usageScope, type UsageScope } from '../server/usageEvents.ts'
import { localModel, managerModel } from '../src/types/atlas.ts'

const gemma = { model: 'gemma4:latest', effort: 'low' } as const
const qwen = { model: localModel, effort: 'medium' } as const

test('brief help keeps the planning budget on both lead routes and skips follow-up suggestions', () => {
  for (const route of [gemma, qwen]) {
    const quick = route === gemma
    const { args, env } = invocation('Claude Code', 'fixture', route, quick, 'lead-help')
    assert.equal(args[args.indexOf('--model') + 1], route.model)
    assert.equal(args[args.indexOf('--effort') + 1], 'low')
    assert.equal(args[args.indexOf('--prompt-suggestions') + 1], 'false')
    assert.equal(args[args.indexOf('--tools') + 1], '')
    assert.ok(args.includes('--strict-mcp-config'))
    assert.equal(env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:11434')
    assert.equal(env.MAX_THINKING_TOKENS, '0')
    assert.equal(env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, '1024')
    const normal = invocation('Claude Code', 'fixture', route, quick)
    assert.equal(normal.env.CLAUDE_CODE_MAX_OUTPUT_TOKENS, quick ? '1024' : undefined)
    assert.ok(!normal.args.includes('--prompt-suggestions'))
    assert.ok(!normal.args.includes('--system-prompt'))
    const advice = invocation('Claude Code', 'fixture', route, quick, 'lead-advice')
    assert.ok(!advice.args.includes('--system-prompt'))
    assert.ok(advice.args.includes('--strict-mcp-config'))
    assert.equal(advice.env.MAX_THINKING_TOKENS, '0')
    assert.equal(args.includes('--system-prompt'), route.effort === 'low')
    if (quick) assert.match(args[args.indexOf('--system-prompt') + 1], /Never disclose/)
  }
})

test('automatic OpenCode worker requests skip reasoning and keep the normal answer length and tool restrictions', () => {
  const { env } = invocation('OpenCode', 'fixture', undefined, false, 'worker')
  const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT!)
  assert.deepEqual(config.enabled_providers, ['office'])
  assert.equal(config.model, 'office/' + localModel)
  assert.deepEqual(config.permission, { '*': 'deny' })
  assert.equal(config.provider.office.options.baseURL, 'http://127.0.0.1:11434/v1')
  assert.deepEqual(config.provider.office.options.extraBody, { reasoning_effort: 'none' })
  assert.equal(env.OPENCODE_DISABLE_MODELS_FETCH, '1')
  for (const route of [qwen, gemma]) {
    assert.deepEqual(invocation('OpenCode', 'fixture', route, false, 'worker'),
      invocation('OpenCode', 'fixture', route))
  }
  const hosted = { model: managerModel, effort: 'high' } as const
  assert.deepEqual(invocation('Codex', 'fixture', hosted, false, 'worker'), invocation('Codex', 'fixture', hosted))
  const normal = invocation('OpenCode', 'fixture')
  assert.equal(JSON.parse(normal.env.OPENCODE_CONFIG_CONTENT!).provider.office.options.extraBody, undefined)
})

test('the ledger keeps actual usage even when a short reply exceeds its hint or a lead runs out of tokens', async t => {
  const scope: UsageScope = { started: Date.now(), persist: false, events: [] }
  const reasons = ['end_turn', 'max_tokens']
  const spawn = t.mock.method(childProcess, 'spawn', () => {
    const proc = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
    queueMicrotask(() => {
      proc.emit('spawn')
      proc.stdout.write(JSON.stringify({
        result: '<think>hidden</think>READY: check the label.', stop_reason: reasons.shift(),
        usage: { input_tokens: 50, output_tokens: 2915 },
      }))
      proc.emit('close', 0, null)
    })
    return proc
  })
  syncBuiltinESMExports()
  t.after(() => { spawn.mock.restore(); syncBuiltinESMExports() })
  const run = () => usageScope.run(scope, () => runLocal('Claude Code', 'Synthetic',
    new AbortController().signal, undefined, undefined, false, 'lead-help'))
  assert.equal(await run(), 'READY: check the label.')
  await assert.rejects(run(), /incomplete/)
  assert.deepEqual(scope.events.map(event => [event.model, event.local, event.output]),
    [[localModel, true, 2915], [localModel, true, 2915]])
  assert.doesNotMatch(JSON.stringify(scope.events), /hidden|READY|Synthetic/)
})
