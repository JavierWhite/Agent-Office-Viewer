import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { localLeadReply, LocalTaskError } from '../server/runner.ts'
import { usageScope, type UsageScope } from '../server/usageEvents.ts'
import { crew } from '../src/data/crew.ts'
import { localModel } from '../src/types/atlas.ts'

const small = 'gemma4:latest'
const tags = { models: [
  { name: localModel, details: { parameter_size: '9B' } },
  { name: small, details: { parameter_size: '7B' } },
] }
const response = {
  done: true, done_reason: 'stop', model: small, message: { role: 'assistant', content: 'READY: Use A4.' },
  prompt_eval_count: 31, eval_count: 7,
}
const scope = (): UsageScope => ({ persist: false, started: Date.now(), events: [] })

test('an automatic local lead answers directly, with truthful attribution and a bounded CLI fallback', async t => {
  let direct = 0, fallback = 0
  const calls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options?: RequestInit) => {
    assert.equal(options?.redirect, 'error')
    if (url === 'http://127.0.0.1:11434/api/tags') return Response.json(tags)
    assert.equal(url, 'http://127.0.0.1:11434/api/chat')
    const body = JSON.parse(String(options?.body))
    assert.equal(body.think, false)
    assert.equal(body.stream, false)
    assert.equal(body.model, small)
    assert.ok(!body.tools)
    assert.match(body.messages[1].content, /Need a size/)
    direct++
    return Response.json({ ...response, done_reason: direct === 1 ? 'stop' : 'length' })
  })
  for (const first of [true, false]) {
    const meter = scope()
    let nova = 0
    const desk: Dispatch = new Dispatch(undefined, async (tool, text, _signal, route) => {
      if (text.includes('Available people: ')) {
        const roster = text.split('Available people: ')[1].split('\n')[0]
        return JSON.stringify({ assignments: crew.filter(a => roster.includes(a.name + ' ('))
          .map(a => ({ name: a.name, brief: 'Review layout.' })) })
      }
      if (text.startsWith('You are Nova,')) {
        if (!nova++) return 'BLOCKED: Need a size.'
        assert.match(text, /Lead feedback: "Use A4\."/)
        return 'Inspect A4 paper margins.'
      }
      if (text.startsWith('You are Forge,')) {
        fallback++
        assert.equal(tool, 'Claude Code')
        assert.equal(route?.model, localModel)
        return response.message.content
      }
      return 'Review page numbering.'
    }, false, localLeadReply)
    desk.subscribe(() => {
      const run = desk.localRuns.find(r => r.agentId === 'office:forge' && r.harness === 'Ollama')
      if (run && run.phase === 'generating') calls.push(run.model)
    })
    const m = await usageScope.run(meter, () => desk.start('Review print layout.', [], true, undefined, true, undefined, false, true))
    assert.equal(m.status, 'done')
    assert.equal(nova, 2)
    assert.equal(fallback, first ? 0 : 1)
    assert.equal(m.events.filter(e => e.kind === 'start' && e.text === 'Helping Nova with Ollama · ' + small).length, 1)
    assert.equal(m.events.filter(e => e.kind === 'chat' && e.by === 'office:forge').length, 1)
    assert.deepEqual(desk.localRuns, [])
    assert.equal(meter.events.length, 1)
    const [event] = meter.events
    assert.deepEqual([event.harness, event.model, event.local, event.cost, event.input, event.output],
      ['Ollama', small, true, 0, 31, 7])
    assert.doesNotMatch(JSON.stringify(event), /A4|Need a size/)
  }
  assert.equal(direct, 2)
  assert.ok(calls.length >= 2 && calls.every(model => model === small))
})

test('direct lead turns reject remote tags, changed models, tool calls, truncated output and cancellation', async t => {
  const meter = scope()
  let remote = true, posts = 0
  let data: unknown = response
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.endsWith('/api/tags')) return Response.json(remote ?
      { models: [tags.models[0], { ...tags.models[1], remote_model: 'cloud' }] } : tags)
    posts++
    return Response.json(data)
  })
  const run = (signal = new AbortController().signal) =>
    usageScope.run(meter, () => localLeadReply('Synthetic', signal, () => {}))
  await assert.rejects(run(), LocalTaskError)
  remote = false
  await assert.rejects(run(AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(posts, 0)
  for (data of [{ ...response, done: false }, { ...response, done_reason: 'length' },
    { ...response, model: 'wrong' }, { ...response, message: { ...response.message, tool_calls: [{}] } }])
    await assert.rejects(run(), LocalTaskError)
  assert.equal(posts, 4)
})
