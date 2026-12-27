import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import { LocalTaskError } from '../server/runner.ts'
import { atlas, configureCrew, defaults } from '../src/data/crew.ts'
import { runtimeSnapshot } from '../src/engine/workflow.ts'
import { disconnectedRuntime, liveRoster, visibleVisitors } from '../src/hooks/liveRoster.ts'
import { localModel, managerModel, type LocalPhase, type OfficeState } from '../src/types/atlas.ts'

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'office-local-run-'))
  t.after(() => {
    configureCrew({ additions: [], removed: [] })
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

test('streamed seats retain local identity and lose active flags without advancing last success when disconnected', () => {
  const seat = { ...atlas, voice: undefined, avatar: undefined, chatting: true, visitLead: 'lead', tool: 'Browser',
    status: 'working' as const, runtimeStatus: 'running' as const, model: 'observed', updatedAt: 800 }
  const live = liveRoster([seat], true)
  assert.equal(live[0].voice, atlas.voice)
  assert.equal(live[0].avatar, atlas.avatar)
  assert.equal(live[0].model, 'observed')
  assert.equal(live[0].status, 'working')
  const [stale] = liveRoster([seat], false)
  assert.equal(stale.runtimeStatus, 'stale')
  assert.equal(stale.status, 'idle')
  assert.equal(stale.updatedAt, 800)
  assert.ok(!stale.chatting && !stale.visitLead && !stale.tool)
  assert.equal(liveRoster(undefined, false).length, defaults.length)
  assert.deepEqual(liveRoster([], true), [])
  assert.equal(disconnectedRuntime(undefined, 1000).at, 0)
  const missed = disconnectedRuntime(runtimeSnapshot(undefined, live, 1000, true), 1500)
  assert.equal(missed.at, 1000)
  assert.equal(missed.history[0].at, 1500)
  assert.equal(missed.totals.running, 0)
  assert.equal(disconnectedRuntime(missed, 2000).at, 1000)
  const visitors = [seat, { ...seat, status: 'waiting' as const }, { ...seat, status: 'error' as const }]
  const previous = visibleVisitors(visitors, false)
  assert.deepEqual(previous.map(a => a.status), ['idle', 'idle', 'error'])
  assert.ok(previous.slice(0, 2).every(a => a.runtimeStatus === 'stale' && !a.tool && !a.chatting && a.updatedAt === 800))
  assert.equal(visibleVisitors(visitors, true), visitors)
  assert.equal(visitors[0].status, 'working')
})

test('only reported local phases reach the office stream and none enter public history', async t => {
  const directory = fixture(t)
  const phases: LocalPhase[] = ['starting', 'loading', 'generating', 'cleanup']
  const seen: LocalPhase[] = []
  const office = new Dispatch(directory, async (_tool, _task, _signal, _route, report) => {
    for (const phase of phases) report?.(phase)
    throw new LocalTaskError('Local model unavailable.')
  })
  office.subscribe(() => {
    for (const run of office.localRuns) {
      assert.equal(run.missionId, office.missions[0].id)
      assert.equal(run.agentId, atlas.id)
      assert.equal(run.harness, 'Codex')
      assert.equal(run.model, localModel)
      assert.ok(run.started <= run.phaseStarted)
      seen.push(run.phase)
    }
  })
  const mission = await office.start('Synthetic private request')
  assert.deepEqual(seen, phases)
  assert.deepEqual(office.localRuns, [])
  assert.equal(office.retryableTask, mission.id)
  assert.doesNotMatch(readFileSync(join(directory, 'history.json'), 'utf8'), /Synthetic private|phaseStarted|retryableTask/)
  assert.equal(new Dispatch(directory).retryableTask, undefined)
})

test('local retry expires, cannot cross a roster change or revive an archived task', async t => {
  fixture(t)
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10000 })
  const desk = new Dispatch(undefined, async () => 'malformed')
  const first = await desk.start('Check the plan')
  assert.equal(first.status, 'failed')
  assert.match(first.events.at(-1)!.text, /malformed/)
  assert.equal(desk.retryableTask, first.id)
  t.mock.timers.tick(600001)
  assert.equal(desk.retryableTask, undefined)
  assert.throws(() => desk.retryLocal(first.id))
  const second = await desk.start('Check the plan')
  desk.changeHistory({ action: 'clear', ids: [second.id] })
  desk.changeHistory({ action: 'restore', ids: [second.id] })
  assert.throws(() => desk.retryLocal(second.id))
  const third = await desk.start('Check the plan')
  desk.changeRoster({ action: 'remove', id: 'office:nova' })
  assert.throws(() => desk.retryLocal(third.id))
})

test('hosted errors and malformed plans never trigger a second charge or enable local replay', async () => {
  for (const invalid of [true, false]) {
    let calls = 0
    const desk = new Dispatch(undefined, async (_tool, _input, _signal, route, report) => {
      calls++
      assert.equal(route?.model, managerModel)
      assert.equal(report, undefined)
      if (invalid) return 'malformed'
      throw new LocalTaskError('Interrupted')
    })
    const mission = await desk.start('Evaluate this plan', [], false, undefined, true, [localModel])
    assert.equal(mission.status, 'failed')
    assert.equal(calls, 1)
    assert.equal(desk.retryableTask, undefined)
    assert.throws(() => desk.retryLocal(mission.id))
  }
})

test('cancelled tasks and attached projects require a fresh submission', async t => {
  const directory = fixture(t)
  const desk = new Dispatch(undefined, async () => 'malformed')
  const pending = desk.start('Cancelled task')
  desk.cancel(desk.missions[0].id)
  const cancelled = await pending
  assert.equal(cancelled.status, 'cancelled')
  assert.throws(() => desk.retryLocal(cancelled.id))
  const project = await desk.start('Project task', [], false, { path: directory, test: 'none' })
  assert.equal(project.status, 'failed')
  assert.equal(desk.retryableTask, undefined)
  assert.throws(() => desk.retryLocal(project.id))
})

test('only a single same-origin local retry can consume the latest failed request', async t => {
  let calls = 0
  const desk = new Dispatch(undefined, async (_tool, _input, _signal, route) => {
    assert.notEqual(route?.model, managerModel)
    calls++
    throw new LocalTaskError('Unavailable')
  })
  const task = await desk.start('Private fixture text')
  const api = createApi(() => desk, async () => undefined)
  const server = createServer((req, res) => void api(req, res, () => res.end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); api.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  const headers = { origin, 'X-Agent-Office': '1', 'Content-Type': 'application/json' }
  const url = origin + '/api/atlas'
  const retry = { retryLocal: task.id }
  const post = (value: object, from = origin) => fetch(url, {
    method: 'POST', headers: { ...headers, origin: from }, body: JSON.stringify(value),
  })
  const state: OfficeState = await (await fetch(url, { headers })).json()
  assert.equal(state.retryableTask, task.id)
  assert.doesNotMatch(JSON.stringify(state), /Private fixture text/)
  assert.equal((await post(retry, 'https://example.invalid')).status, 403)
  assert.equal((await post({ ...retry, gptAtlas: true })).status, 400)
  assert.equal((await post({ retryLocal: 'other' })).status, 409)
  assert.equal(calls, 1)
  const responses = await Promise.all([post(retry), post(retry)])
  assert.deepEqual(responses.map(r => r.status).sort(), [202, 409])
  assert.equal(calls, 2)
  assert.notEqual(desk.missions[0].id, task.id)
  assert.equal(desk.missions[1].id, task.id)
  assert.equal(desk.missions[1].status, 'failed')
})
