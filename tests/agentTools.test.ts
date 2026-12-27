import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { configureCrew, member } from '../src/data/crew.ts'
import { loadRoster } from '../server/roster.ts'
import type { Run } from '../server/runner.ts'

const id = 'office:nova'
const grant = { id, tool: 'office-utils', action: 'enable' }
function fixture(t: TestContext, run?: Run) {
  const directory = mkdtempSync(join(tmpdir(), 'office-access-'))
  const desk = new Dispatch(directory, run ?? (async () => { throw Error('Unexpected inference') }))
  t.after(() => {
    desk.tools.close()
    configureCrew(loadRoster())
    rmSync(directory, { force: true, recursive: true })
  })
  return { directory, desk }
}

test('granting a read-only MCP session survives reload and shuts down on reserve', async t => {
  const { desk, directory } = fixture(t)
  const tool = () => desk.tools.snapshot().states[0]
  assert.deepEqual(desk.tools.snapshot().states, [])
  for (const extra of [{ tool: 'unregistered' }, { id: 'outside' }, { action: 'check' }, { command: 'anything' }])
    await assert.rejects(desk.changeAccess({ ...grant, ...extra }))
  await desk.changeAccess(grant)
  await desk.changeAccess(grant)
  assert.equal(desk.tools.snapshot().states.length, 1)
  await desk.tools.run(member(id)!, 'test', new AbortController().signal, async text => {
    assert.ok(text.includes('Read-only office context'))
    assert.equal(tool().inUse, 1)
    return 'ok'
  })
  assert.equal(tool().inUse, 0)
  assert.equal(tool().uses, 1)
  assert.equal(tool().operation, 'get_office_time')
  await desk.changeAccess({ ...grant, action: 'check' })
  assert.ok(tool().checkedAt)
  assert.equal(tool().uses, 1)
  desk.changeRoster({action:'remove', id})
  assert.equal(tool(), undefined)
  desk.changeRoster({action:'restore', id})
  assert.equal(tool().id, id)
  desk.tools.close()
  const restarted = new Dispatch(directory)
  t.after(() => restarted.tools.close())
  assert.equal(restarted.tools.snapshot().states[0].uses, 0)
  await restarted.changeAccess({ ...grant, action: 'disable' })
  assert.deepEqual(loadRoster(directory).access, {})
})

test('tool use is isolated by resident, omits arguments and results, and clears after a failure', async t => {
  const prompts: string[] = []
  const { desk } = fixture(t, async (_, prompt) => {
    prompts.push(prompt)
    if (prompts.length === 3) throw new Error('fixture failure')
    return JSON.stringify({ reply: 'Ok' })
  })
  await desk.changeAccess({ ...grant, tool: 'task-review' })
  await desk.chat('office:byte', 'private fixture')
  await desk.chat(id, 'private fixture for a UI test')
  assert.doesNotMatch(prompts[0], /Read-only office context/)
  assert.match(prompts[1], /keyboard access/)
  await assert.rejects(desk.chat(id, 'private fixture'))
  const snapshot = desk.tools.snapshot()
  assert.equal(snapshot.states[0].inUse, 0)
  assert.equal(snapshot.states[0].uses, 2)
  assert.doesNotMatch(JSON.stringify(snapshot), /private fixture|keyboard access|reply/)
})

test('disabling a tool before delivery discards an in-flight result', async t => {
  const { desk } = fixture(t)
  await desk.changeAccess({ ...grant, tool: 'team-capacity' })
  const pending = desk.tools.run(member(id)!, 'Check seats', new AbortController().signal, async text => text)
  await desk.changeAccess({ ...grant, tool: 'team-capacity', action: 'disable' })
  assert.equal(await pending, '')
  assert.equal(desk.tools.snapshot().events.some(e => e.event === 'used'), false)
})

test('hosted planning gets no integration context and policy changes publish once', async t => {
  const prompts: string[] = []
  const { desk } = fixture(t, async (_, input) => { prompts.push(input); return 'invalid plan' })
  let frames = 0
  desk.subscribe(() => frames++)
  desk.configureCleanup({enabled:true, minutes:1, scope:'custom'})
  assert.equal(frames, 1)
  await desk.changeAccess({ ...grant, id: 'office:atlas', tool: 'task-review' })
  await desk.start('Design the UI', ['office:forge'], false, undefined, false, ['qwen3.5:latest'])
  assert.ok(prompts.length && prompts.every(input => !input.includes('Read-only office context')))
  assert.equal(desk.tools.snapshot().states[0].uses, 0)
})
