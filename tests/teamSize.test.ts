import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import { loadRoster, saveRoster } from '../server/roster.ts'
import { atlas, configureCrew, crew, defaults, leads, member, nextSpecialist, reserved } from '../src/data/crew.ts'
import type { Mission } from '../src/types/atlas.ts'

const art = leads.find(lead => lead.department === 'Art')!
const dev = leads.find(lead => lead.department === 'Dev')!
const running: Mission = {
  id: 'resize', started: 1, status: 'running', title: 'Resize',
  events: [{ at: 2, by: atlas.id, kind: 'assign', text: 'Plan', to: dev.id }],
}

test('quick additions for all six leads are unique, valid and accepted by the regular roster path', () => {
  let roster = saveRoster(loadRoster(), {
    action: 'add', name: 'sOrA', role: 'Illustrator', lead: dev.id, harness: 'Codex',
  })
  const custom = roster.additions[0]
  roster = saveRoster(roster, { action: 'remove', id: custom.id })
  const firstArt = nextSpecialist(art, roster)
  assert.ok(firstArt.action === 'add' && firstArt.name.toLowerCase() !== custom.name.toLowerCase())
  roster = saveRoster(roster, nextSpecialist(dev, roster))
  for (const lead of leads) {
    for (let n = 0; n < 5; n++) {
      const change = nextSpecialist(lead, roster)
      assert.equal(change.action, 'add')
      assert.equal(change.lead, lead.id)
      assert.equal(change.harness, 'OpenCode')
      assert.ok(change.role.trim())
      roster = saveRoster(roster, change)
    }
  }
  const names = [...defaults, ...roster.additions].map(a => a.name.toLowerCase())
  assert.equal(new Set(names).size, names.length)
})

test('quick restore is department-specific and preserves the exact reserve identity and harness', () => {
  let roster = saveRoster(loadRoster(), {
    action: 'add', name: 'Flame', role: 'Shader Artist', lead: art.id, harness: 'Claude Code',
  })
  const first = roster.additions[0]
  for (const id of ['office:nova', first.id, 'office:luna'])
    roster = saveRoster(roster, { action: 'remove', id })
  assert.deepEqual(nextSpecialist(art, roster), { action: 'restore', id: first.id })
  roster = saveRoster(roster, nextSpecialist(art, roster))
  assert.deepEqual(roster.additions, [first])
  assert.deepEqual(nextSpecialist(art, roster), { action: 'restore', id: 'office:luna' })
  assert.deepEqual(nextSpecialist(dev, roster), { action: 'restore', id: 'office:nova' })
})

test('the same reservation check covers handoffs, prior work, meetings, file owners and parallel workers', () => {
  const held = reserved({
    ...running, active: 'office:byte', parallel: ['office:nova'], meeting: ['office:iris', 'office:milo'],
    checkIn: { manager: 'office:pip', lead: art.id }, ownerIds: ['office:ruby'],
    events: [
      ...running.events,
      { at: 3, kind: 'assign', by: dev.id, text: 'Build', to: 'office:flux' },
      { at: 4, kind: 'work', by: 'office:echo', text: 'Ready' },
    ],
  })
  for (const name of ['byte', 'nova', 'iris', 'milo', 'pip', 'ruby', 'flux', 'echo'])
    assert.ok(held.has('office:' + name), name)
  assert.ok(!held.has('office:luna'))
  assert.equal(reserved({ ...running, status: 'done', active: 'office:byte' }).size, 0)
  assert.equal(reserved().size, 0)
})

test('Atlas routing and swarms protect the whole roster, a lead protects only their own team while planning', () => {
  for (const held of [
    reserved({ ...running, events: [], active: atlas.id }),
    reserved({ ...running, swarm: 'requested' }),
    reserved({ ...running, swarm: 'active' }),
  ]) assert.ok(defaults.filter(a => a.rank === 'worker').every(a => held.has(a.id)))
  const held = reserved({ ...running, active: dev.id })
  assert.ok(held.has('office:nova') && !held.has('office:milo'))
  assert.ok(!reserved({ ...running, active: atlas.id }).has('office:milo'))
})

test('real dispatch permits expansion during routing, then only releases workers outside the lead plan', async t => {
  t.after(() => configureCrew(loadRoster()))
  let planned!: () => void
  const planning = new Promise<void>(resolve => { planned = resolve })
  const office = new Dispatch(undefined, async (_tool, _prompt, signal) => {
    if (office.missions[0].active === atlas.id)
      return JSON.stringify({ assignments: [{ name: dev.name, brief: 'Plan the work' }] })
    planned()
    return new Promise<string>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  })
  const task = office.start('Build a preview', [dev.id])
  try {
    office.changeRoster(nextSpecialist(art, office.roster))
    assert.equal(crew.length, defaults.length + 1)
    assert.throws(() => office.changeRoster({ action: 'remove', id: 'office:luna' }), /Finish/)
    await planning
    assert.throws(() => office.changeRoster({ action: 'remove', id: 'office:nova' }), /Finish/)
    office.changeRoster({ action: 'remove', id: 'office:luna' })
    assert.equal(member('office:luna')?.name, 'Luna')
    assert.ok(!crew.some(a => a.id === 'office:luna'))
    office.changeRoster(nextSpecialist(art, office.roster))
    assert.ok(crew.some(a => a.id === 'office:luna'))
  } finally {
    office.cancel(office.missions[0].id)
    await task
  }
})
