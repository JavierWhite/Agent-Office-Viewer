import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { invocation, LocalTaskError, type Run } from '../server/runner.ts'
import { atlas, configureCrew, crew, leads } from '../src/data/crew.ts'
import { localModel, managerModel, type Harness } from '../src/types/atlas.ts'

const small = 'gemma4:latest'
const forge = 'office:forge'
const standard = { name: localModel, details: { parameter_size: '9.7B' } }
const gemma = { name: small, details: { parameter_size: '7.5B' } }

function inventory(t: TestContext, models: object[] = [standard, gemma]) {
  const reads: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    reads.push(String(url))
    return Response.json({ models })
  })
  t.after(() => {
    configureCrew({ additions: [], removed: [] })
    assert.ok(reads.every(url => url === 'http://127.0.0.1:11434/api/tags'))
  })
}

function assignments(id: string) {
  const team = id === atlas.id ? leads : crew.filter(member => member.parentAgentId === id)
  return JSON.stringify({
    title: 'Transit map',
    assignments: team.map((member, index) => ({ name: member.name, brief: 'Inspect map section ' + (index + 1) + '.' })),
    routes: Object.fromEntries(crew.map(member => [member.name, [localModel, 'medium']])),
  })
}

type Turn = { id: string; tool: Harness; model: string; quick: boolean; kind?: string }
const firstPlan = { id: forge, tool: 'OpenCode', model: small, quick: true, kind: 'lead-plan' }

// Observe the live route at generation time. A later help call can change the
// allocation, and the permanent roster should never change with either turn.
function observe(desk: Dispatch, id: string, [tool, , , route, phase, quick, kind]: Parameters<Run>): Turn {
  phase?.('generating')
  const live = desk.localRuns.find(entry => entry.agentId === id)
  assert.equal(live?.harness, tool)
  assert.equal(live?.model, route?.model ?? localModel)
  return { id, tool, model: route?.model ?? localModel, quick: !!quick, kind }
}

test('six automatic text swarm plans use isolated OpenCode, then the same lead answers on Claude Code', async t => {
  inventory(t)
  const turns: Turn[] = []
  let nova = 0
  const desk: Dispatch = new Dispatch(undefined, async (...args) => {
    const mission = desk.missions[0]
    const id = mission.active!
    if (id === atlas.id) return turns.length ? 'Compare route labels.' : assignments(id)
    if (leads.some(lead => lead.id === id)) {
      const turn = observe(desk, id, args)
      turns.push(turn)
      if (turn.kind === 'lead-help') return 'READY: Use amber.'
      const [tool, , , route, , quick, kind] = args
      const { args: cli, env } = invocation(tool, 'fixture', route, quick, kind)
      assert.deepEqual(route, { model: small, effort: 'low' })
      assert.equal(cli[cli.indexOf('--model') + 1], 'office/' + small)
      const config = JSON.parse(env.OPENCODE_CONFIG_CONTENT!)
      assert.deepEqual(config.enabled_providers, ['office'])
      assert.equal(config.provider.office.options.baseURL, 'http://127.0.0.1:11434/v1')
      assert.equal(config.provider.office.options.extraBody.reasoning_effort, 'none')
      assert.deepEqual(config.permission, { '*': 'deny' })
      assert.equal(config.model, 'office/' + small)
      assert.equal(config.small_model, config.model)
      assert.equal(config.share, 'disabled')
      assert.equal(env.OPENCODE_DISABLE_MODELS_FETCH, '1')
      assert.equal(env.OPENCODE_DISABLE_DEFAULT_PLUGINS, '1')
      assert.equal(env.OPENCODE_DISABLE_PROJECT_CONFIG, '1')
      return assignments(id)
    }
    if (id === 'office:nova') return nova++ ? 'Check amber routes.' : 'BLOCKED: Which shade?'
    return 'Inspect stop labels.'
  })
  const result = await desk.start('Review a transit map.', [], true, undefined, true, undefined, false, true)
  assert.equal(result.status, 'done')
  assert.deepEqual(turns, [
    ...leads.map(({ id }) => ({ ...firstPlan, id })),
    { id: forge, tool: 'Claude Code', model: small, quick: true, kind: 'lead-help' },
  ])
  assert.equal(nova, 2)
  assert.equal(result.events.filter(e => e.kind === 'assign').length, crew.length - 1)
  assert.ok(leads.every(lead => lead.harness === 'Claude Code'))
  assert.deepEqual(desk.localRuns, [])
})

for (const failure of ['incomplete', 'unavailable', 'cancelled'] as const) {
  test('initial planner recovery is bounded and isolated to one lead (' + failure + ')', async t => {
    inventory(t)
    const turns: Turn[] = []
    const desk: Dispatch = new Dispatch(undefined, async (...args) => {
      const mission = desk.missions[0]
      const id = mission.active!
      if (id === atlas.id) return turns.length ? 'Check map contrast.' : assignments(id)
      if (!leads.some(lead => lead.id === id)) return 'Inspect stop labels.'
      turns.push(observe(desk, id, args))
      if (id === forge && turns.length === 1) {
        if (failure === 'cancelled') desk.cancel(mission.id)
        if (failure !== 'incomplete') throw new LocalTaskError('synthetic-private-diagnostic')
        return JSON.stringify({ assignments: [{ name: 'Nova', brief: 'Inspect labels.' }] })
      }
      if (id === forge) assert.ok(!mission.events.some(e => e.by === forge && e.kind === 'assign'))
      return assignments(id)
    })
    const result = await desk.start('Review transit labels.', [], true, undefined, true, undefined, false, true)
    assert.deepEqual(turns[0], firstPlan)
    assert.deepEqual(desk.localRuns, [])
    assert.doesNotMatch(JSON.stringify(result), /synthetic-private-diagnostic/)
    if (failure === 'cancelled') {
      assert.equal(result.status, 'cancelled')
      assert.equal(turns.length, 1)
      return
    }
    assert.equal(result.status, 'done')
    assert.deepEqual(turns[1], { id: forge, tool: failure === 'incomplete' ? 'OpenCode' : 'Claude Code',
      model: localModel, quick: false, kind: 'plan-retry' })
    assert.deepEqual(turns.slice(2), leads.filter(a => a.id !== forge).map(({ id }) => ({ ...firstPlan, id })))
    assert.equal(result.events.filter(e => e.kind === 'assign' && e.by === forge).length, 3)
  })
}

for (const mode of ['off', 'project', 'hosted', 'ordinary', 'pinned', 'custom', 'custom OpenCode',
  'missing', 'remote', 'oversized'] as const) {
  test('the first lead preserves the existing route outside automatic small-model planning (' + mode + ')', async t => {
    inventory(t, mode === 'missing' ? [standard] :
      mode === 'remote' ? [standard, { ...gemma, remote_host: 'outside.invalid' }] :
        mode === 'oversized' ? [standard, { ...gemma, details: { parameter_size: '12B' } }] : undefined)
    const turns: Turn[] = []
    const desk: Dispatch = new Dispatch(undefined, async (...args) => {
      const mission = desk.missions[0]
      const id = mission.active!
      if (id === atlas.id) {
        if (mode === 'hosted') assert.equal(args[3]?.model, managerModel)
        return assignments(id)
      }
      turns.push(observe(desk, id, args))
      // Stop at the route boundary so no project tools or workers can run.
      desk.cancel(mission.id)
      return ''
    })
    if (mode === 'pinned' || mode === 'custom' || mode === 'custom OpenCode') {
      desk.changeRoster({ action: 'profile', id: forge, expected: null, profile: {
        role: 'Route reviewer', skills: [], harness: mode === 'custom OpenCode' ? 'OpenCode' : 'Claude Code',
        deployment: mode === 'pinned' ? 'local' : 'auto', model: mode === 'pinned' ? small : localModel,
      } })
    }
    const path = mode === 'project' ? mkdtempSync(join(tmpdir(), 'planning-test-')) : undefined
    if (path) t.after(() => rmSync(path, { recursive: true, force: true }))
    const mission = await desk.start('Review the transit map.', [], true,
      path ? { path, test: 'none' } : undefined, mode !== 'ordinary',
      mode === 'hosted' ? [localModel] : undefined, false, mode !== 'off')
    assert.equal(mission.status, 'cancelled')
    const quick = mode === 'custom' || mode === 'project' || mode === 'ordinary'
    assert.deepEqual(turns, [{ id: forge, tool: mode === 'custom OpenCode' ? 'OpenCode' : 'Claude Code',
      model: quick || mode === 'pinned' ? small : localModel, quick, kind: undefined }])
    assert.deepEqual(desk.localRuns, [])
  })
}
