import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { answer, openCodeComplete, runLocal } from '../server/runner.ts'
import { harnessTokens } from '../server/usageEvents.ts'
import type { LocalPhase } from '../src/types/atlas.ts'

const sessionID = 'session-a'
const ids = { sessionID, messageID: 'message-a' }
const start = { type: 'step_start', sessionID, part: { ...ids, type: 'step-start' } }
const text = { type: 'text', sessionID, part: { ...ids, type: 'text', text: 'Ready.' } }
const finish = {
  type: 'step_finish', sessionID,
  part: { ...ids, type: 'step-finish', reason: 'stop', tokens: { input: 12, output: 3 } },
}
const lines = (...events: unknown[]) => events.map(event => JSON.stringify(event) + '\n').join('')

test('a complete OpenCode response preserves public text and one usage event even if the CLI stays open', () => {
  const output = lines(start, text, finish)
  for (const stream of [output, output.replaceAll('\n', '\r\n')]) {
    assert.equal(openCodeComplete(stream), true)
    assert.equal(answer('OpenCode', stream), 'Ready.')
    assert.deepEqual(harnessTokens('OpenCode', stream), [
      { input: 12, output: 3, cached: 0, written: 0, reasoning: 0 },
    ])
  }
  assert.equal(openCodeComplete(lines(
    { type: 'step_start' }, { type: 'text', part: { text: 'Ready.' } },
    { type: 'step_finish', part: { reason: 'stop' } },
  )), true)
})

test('a partial pipe chunk or malformed record cannot complete a still-running OpenCode invocation', () => {
  const output = lines(start, text, finish)
  for (let size = 0; size < output.length; size++) {
    assert.equal(openCodeComplete(output.slice(0, size)), false, 'prefix length ' + size)
  }
  for (const stream of [lines(start) + 'invalid\n' + lines(text, finish), output + '{', output + 'invalid\n']) {
    assert.equal(openCodeComplete(stream), false)
  }
})

test('OpenCode requires a single ordered step and a public answer before accepting stop', () => {
  for (const stream of [
    lines(text, finish), lines(start, finish), lines(text, start, finish), lines(start, finish, text),
    lines(start, start, text, finish), lines(start, text, finish, finish), lines(start, text, finish, text),
  ]) assert.equal(openCodeComplete(stream), false)
  for (const content of [undefined, null, 7, '  ', '<think>hidden</think>', '<think>unfinished']) {
    assert.equal(openCodeComplete(lines(start, { ...text, part: { ...text.part, text: content } }, finish)), false)
  }
})

test('OpenCode joins text fragments before removing private thinking, including an unfinished tail', () => {
  const pieces = ['<thi', 'nk>hidden</think>', 'Ready', '. ✓', '<think>unfinished']
  const parts = pieces.map(content => ({ ...text, part: { ...text.part, text: content } }))
  const output = lines(start, ...parts, finish)
  assert.equal(openCodeComplete(output), true)
  assert.equal(answer('OpenCode', output), 'Ready. ✓')
})

test('OpenCode tool requests, errors and unsupported records never authorize early completion', () => {
  for (const type of ['error', 'tool_use', 'tool_call', 'unrecognized']) {
    assert.equal(openCodeComplete(lines(start, text, { type }, finish)), false, type)
    assert.equal(openCodeComplete(lines(start, text, finish, { type })), false, type)
  }
  for (const reason of ['tool-calls', 'length', 'error', 'unknown', 'STOP', undefined]) {
    const other = { ...finish, part: { ...finish.part, reason } }
    assert.equal(openCodeComplete(lines(start, text, other)), false)
  }
})

test('an error or mismatched part inside an otherwise valid OpenCode event invalidates early completion', () => {
  const records = [start, text, finish]
  for (const [index, record] of records.entries()) {
    for (const invalid of [
      { ...record, type: null },
      { ...record, error: { type: 'interrupted' } },
      { ...record, part: { ...record.part, error: { type: 'failed' } } },
      { ...record, part: { ...record.part, type: 'tool' } },
    ]) {
      const stream = records.map((event, i) => i === index ? invalid : event)
      assert.equal(openCodeComplete(lines(...stream)), false)
    }
  }
})

test('matching malformed OpenCode identifiers are insufficient evidence of a single turn', () => {
  for (const bad of ['', '   ', 3, false, null]) {
    const records = [start, text, finish]
    const sessions = records.map(event => ({
      ...event, sessionID: bad, part: { ...event.part, sessionID: bad },
    }))
    const messages = records.map(event => ({ ...event, part: { ...event.part, messageID: bad } }))
    assert.equal(openCodeComplete(lines(...sessions)), false)
    assert.equal(openCodeComplete(lines(...messages)), false)
  }
})

test('a stop from another OpenCode session or message never completes this response', () => {
  for (const other of [
    { ...finish, sessionID: 'session-b' },
    { ...finish, part: { ...finish.part, sessionID: 'session-b' } },
    { ...finish, part: { ...finish.part, messageID: 'message-b' } },
  ]) assert.equal(openCodeComplete(lines(start, text, other)), false)
  const otherText = { ...text, part: { ...text.part, messageID: 'message-b' } }
  assert.equal(openCodeComplete(lines(start, otherText, finish)), false)
})

test('the local CLI emits actual load, generation and cleanup stages and sanitizes malformed replies', async t => {
  const phases: LocalPhase[] = []
  let output = lines({ type: 'item.completed', item: { type: 'agent_message', text: 'Ready.' } })
  const warm = t.mock.method(globalThis, 'fetch', async () => {
    assert.equal(phases.at(-1), 'loading')
    return Response.json({ done: true })
  })
  const spawn = t.mock.method(childProcess, 'spawn', () => {
    const proc = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() })
    queueMicrotask(() => {
      proc.emit('spawn')
      proc.stdout.write(output)
      proc.emit('close', 0, null)
    })
    return proc
  })
  syncBuiltinESMExports()
  t.after(() => { spawn.mock.restore(); syncBuiltinESMExports() })
  const run = () => runLocal('Codex', 'Synthetic', new AbortController().signal, undefined,
    phase => phases.push(phase))
  assert.equal(await run(), 'Ready.')
  assert.deepEqual(phases, ['starting', 'loading', 'generating', 'cleanup'])
  phases.length = 0
  output = 'malformed private diagnostic'
  await assert.rejects(run(), error => {
    assert.match(String(error), /malformed output/)
    assert.doesNotMatch(String(error), /private diagnostic/)
    return true
  })
  assert.deepEqual(phases, ['starting', 'loading', 'generating', 'cleanup'])
  assert.equal(warm.mock.callCount(), 2)
  assert.equal(spawn.mock.callCount(), 2)
})
