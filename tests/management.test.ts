import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { readFeed } from '../server/feed.ts'
import { loadRoster, saveRoster } from '../server/roster.ts'
import { checkModel } from '../server/runner.ts'
import { atlas, configureCrew, defaults, member, staffing } from '../src/data/crew.ts'
import { validName } from '../src/engine/integrations.ts'
import { monitorInfo } from '../src/engine/monitor.ts'
import { localModel, managerModel, type AgentProfile } from '../src/types/atlas.ts'

const profile: AgentProfile = { role: 'Lighting artist', harness: 'Codex', deployment: 'local',
  model: 'gemma4:latest', skills: ['Light design', 'C++'] }
const id = 'office:luna'
const update = { action: 'profile', id, expected: null, profile }
function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'office-profiles-'))
  t.after(() => {
    configureCrew(loadRoster())
    rmSync(dir, { recursive: true, force: true })
  })
  return dir
}

test('a saved profile changes dispatch, survives restart and restores the original without rewriting credits', async t => {
  const directory = fixture(t)
  const calls: { tool: string; prompt: string; model?: string }[] = []
  const plan = (name: string) => JSON.stringify({ assignments: [{ name, brief: 'Check the key light.' }] })
  const steps = [plan('Pixel'), plan('Luna'), 'Too bright?', 'Try a softbox.', 'Use a wide key.', 'Ready.']
  const office = new Dispatch(directory, async (tool, prompt, _signal, allocation) => {
    calls.push({ tool, prompt, model: allocation?.model })
    return steps.shift()!
  })
  office.changeRoster(update)
  const task = office.start('Improve the lighting', ['office:pixel'])
  assert.throws(() => office.changeRoster({ ...update, expected: profile, profile: null }), /Finish/)
  const result = await task
  assert.equal(result.status, 'done')
  assert.equal(calls[4].tool, 'Codex')
  assert.match(calls[1].prompt, /Luna \(Lighting artist, Light design, C\+\+\)/)
  assert.match(calls[4].prompt, /Light design/)
  assert.equal(calls[4].model, profile.model)
  configureCrew(loadRoster())
  const reopened = new Dispatch(directory)
  assert.equal(member(id)?.rank, 'worker')
  assert.equal(member(id)?.role, profile.role)
  assert.deepEqual(member(id)?.skills, profile.skills)
  assert.throws(() => reopened.changeRoster(update), /changed elsewhere/)
  reopened.changeRoster({ ...update, expected: profile, profile: null })
  assert.deepEqual(member(id), defaults.find(a => a.id === id))
  assert.equal(reopened.missions[0].allocations?.[id].model, profile.model)
  assert.ok(reopened.missions[0].events.some(e => e.by === id))
})

test('profile validation prevents fabricated agents, invalid labels, privilege escalation and unsupported models', t => {
  fixture(t)
  const roster = loadRoster()
  assert.throws(() => saveRoster(roster, { ...update, id: 'session' }), /active office/)
  for (const patch of [{ skills: ['Art', ' art '] }, { skills: ['cat\nfile'] }, { skills: Array(25).fill('a') },
    { role: '' }, { role: 'Bearer synthetic' }, { skills: ['sk-FakeForTesting'] },
    { harness: 'cmd' }, { model: 'other' }, { deployment: 'auto' },
    { deployment: 'cloud', model: managerModel }])
    assert.throws(() => saveRoster(roster, { ...update, profile: { ...profile, ...patch } }))
  const local = { ...profile, skills: [], role: 'Director', deployment: 'auto', model: localModel }
  configureCrew(saveRoster(roster, { ...update, profile: local }))
  assert.equal(member(id)?.rank, 'worker')
  assert.deepEqual(member(id)?.skills, [])
  const reserve = saveRoster(roster, { action: 'remove', id })
  assert.throws(() => saveRoster(reserve, update), /active office/)
  const custom = saveRoster(roster, { action: 'add', lead: 'office:pixel', name: 'Eiko', role: 'Animator', harness: 'OpenCode' })
  const key = custom.additions[0].id
  configureCrew(saveRoster(custom, { ...update, id: key }))
  assert.equal(member(key)?.role, profile.role)
  assert.equal(member(key)?.parentAgentId, 'office:pixel')
})

test('a specialist restored during a handoff runs on the pinned model displayed at their desk', async t => {
  const iris = 'office:iris'
  const calls: string[] = []
  let joined = false
  const desk = new Dispatch(fixture(t), async (tool, _input, _signal, route) => {
    const mission = desk.missions[0]
    const active = mission.active!
    const plan = (name: string) => JSON.stringify({ assignments: [{ name, brief: 'Check contrast.' }] })
    if (active === atlas.id && !joined) return plan('Pixel')
    if (active === 'office:pixel') return plan(joined ? 'Iris' : 'Luna')
    if (active === id && !joined) {
      joined = true
      desk.changeRoster({ action: 'restore', id: iris })
    }
    if (active === iris) {
      const screen = staffing(mission).find(a => a.id === iris)!
      calls.push([tool, route?.model, screen.model].join('/'))
    }
    return 'Reviewed.'
  })
  desk.changeRoster({ ...update, id: iris })
  desk.changeRoster({ action: 'remove', id: iris })
  const result = await desk.start('Look at the palette', ['office:pixel'], false, undefined, false, undefined, true)
  assert.equal(result.status, 'done')
  assert.ok(calls.length && calls.every(call => call === 'Codex/gemma4:latest/gemma4:latest'))
})

test('availability reports only allowed installed offline models', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ models: [
    { name: localModel }, { name: 'someone-else' }, { name: profile.model, remote_host: 'cloud' },
  ] }))
  let installed: string[] = []
  assert.equal(await checkModel(models => { installed = models }), undefined)
  assert.deepEqual(installed, [localModel])
})

test('a cloud preference cannot send a local task, chat or vote to a hosted model', async t => {
  const calls: string[] = []
  const office = new Dispatch(fixture(t), async (_tool, _prompt, _signal, allocation) => {
    calls.push(allocation?.model ?? localModel)
    return 'invalid plan'
  })
  const patch = { ...update, id: atlas.id, profile: { ...profile, deployment: 'cloud', model: managerModel } }
  assert.throws(() => office.changeRoster({ ...patch, profile: { ...patch.profile, harness: 'OpenCode' } }))
  office.changeRoster(patch)
  assert.equal(atlas.modelType, 'cloud')
  assert.equal(staffing(undefined, atlas.id)[0].model, localModel)
  await office.start('Plan my next sprint', ['office:pixel'])
  assert.ok(calls.length && calls.every(m => m === localModel))
})

test('desk metadata distinguishes the application from the harness and labels old or missing observations', () => {
  assert.equal(monitorInfo(atlas).application, 'Not reported')
  const agent = { ...atlas, tool: 'Blender' }
  assert.equal(monitorInfo(agent).application, 'Last · Blender')
  assert.match(monitorInfo({ ...agent, status: 'working' }).title, /Codex · App: Blender · qwen/)
  assert.equal(monitorInfo({ ...agent, status: 'working', tool: agent.harness }).application, 'CLI session')
  for (const name of ['@vitejs/plugin-react', 'CAD tools', 'office_portraits']) assert.equal(validName(name), true)
  for (const name of ['https://example.test', 'sk-private', 'run & exit', 'file\nname']) assert.equal(validName(name), false)
})

test('overlapping polls share work only for identical source choices and refresh after settlement', async t => {
  const dir = fixture(t)
  const paths = { codex: dir, codexArchive: join(dir,'none'), claude: dir, claudeDesktop: [join(dir,'none')], opencode: join(dir,'missing.db'), custom: dir }
  const poll = () => readFeed('day', paths, undefined, ['Custom JSON'])
  const pending = poll()
  assert.equal(pending, poll())
  const disabled = readFeed('day', paths, undefined, [])
  assert.deepEqual((await disabled).sources, [])
  assert.deepEqual((await pending).sources, [{ name: 'Custom JSON', count: 0 }])
  writeFileSync(join(dir,'bad.json'), 'malformed')
  assert.equal((await poll()).sources[0].note, '1 invalid snapshots skipped')
  assert.deepEqual((await readFeed('day', paths, undefined, ['Codex'])).sources, [{ name: 'Codex', count: 0 }])
})

test('disabled feeds skip file checks and a rotating log does not drop other sessions', async t => {
  const dir = fixture(t)
  const paths = { codex: dir, codexArchive: join(dir,'none'), claude: dir, claudeDesktop: [join(dir,'none')], opencode: join(dir,'missing.db'), custom: dir }
  const gone = join(dir,'gone.jsonl')
  writeFileSync(gone, '{}')
  writeFileSync(join(dir, 'active.jsonl'), JSON.stringify({type:'event_msg',payload:{type:'task_started'}}))
  const stat = fs.stat
  const probe = t.mock.method(fs, 'stat', async (path: string) => {
    if (path === gone) throw Object.assign(new Error('rotated'), { code: 'ENOENT' })
    return stat(path)
  })
  syncBuiltinESMExports()
  t.after(() => { probe.mock.restore(); syncBuiltinESMExports() })
  await readFeed('day', paths, undefined, [])
  assert.equal(probe.mock.callCount(), 0)
  const feed = await readFeed('day', paths, undefined, ['Codex'])
  assert.deepEqual(feed.sources, [{ name: 'Codex', count: 1 }])
  assert.equal(feed.agents.length, 1)
})
