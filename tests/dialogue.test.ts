import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import { loadRoster, saveRoster } from '../server/roster.ts'
import type { Run } from '../server/runner.ts'
import { atlas, crew, leads, configureCrew } from '../src/data/crew.ts'
import { localModel, type OfficeState } from '../src/types/atlas.ts'

const artist = 'office:luna'
const priority = 'Focus on release testing'
const nominate = JSON.stringify({ nominee: 'Luna', reason: 'Another illustrator can provide coverage.' })
const remove = JSON.stringify({ choice: 'remove', reason: 'Coverage checked.' })
const keep = JSON.stringify({ choice: 'keep', reason: 'The release needs new icons.' })
const reply = JSON.stringify({ reply: 'We could test the checkout.' })

function fixture(t: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'office-dialogue-'))
  t.after(() => {
    configureCrew({ additions: [], removed: [] })
    rmSync(directory, { force: true, recursive: true })
  })
  return directory
}

test('direct chat uses only the fixed local text endpoint without a harness, tool or remote model', async (t) => {
  const requests: { url: string; init?: RequestInit }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
    requests.push({ url, init })
    return Response.json({ done: true, response: reply, thinking: 'private reasoning' })
  })
  const office = new Dispatch()
  for (const agent of [atlas, leads[0], crew.find((a) => a.id === artist)!]) {
    const result = await office.chat(agent.id, 'Can you help?')
    assert.deepEqual(result, JSON.parse(reply))
    const { url, init } = requests.at(-1)!
    assert.equal(url, 'http://127.0.0.1:11434/api/generate')
    assert.equal(init?.redirect, 'error')
    const data = JSON.parse(String(init?.body))
    assert.equal(data.model, localModel)
    assert.equal(data.tools, undefined)
    assert.equal(data.format, 'json')
    assert.ok(data.prompt.includes(agent.voice))
  }
})

test('chat turns stay in their own thread, disappear on clear or removal and never become tasks', async (t) => {
  const directory = fixture(t)
  const calls: string[] = []
  const office = new Dispatch(directory, async (_, prompt) => {
    calls.push(prompt)
    return reply
  })
  await office.chat(artist, 'My private sketch')
  await office.chat(atlas.id, 'What did Luna say?')
  assert.doesNotMatch(calls.at(-1)!, /private sketch|test the checkout/)
  await office.chat(artist, 'What next?')
  assert.match(calls.at(-1)!, /private sketch.*test the checkout/)
  office.clearChat(artist)
  await office.chat(artist, 'New thread')
  assert.doesNotMatch(calls.at(-1)!, /private sketch|test the checkout/)
  assert.deepEqual(readdirSync(directory), [])
  office.changeRoster({ action: 'remove', id: artist })
  await assert.rejects(office.chat(artist, 'Still there?'), /enabled/)
  office.changeRoster({ action: 'restore', id: artist })
  await office.chat(artist, 'Welcome back')
  assert.doesNotMatch(calls.at(-1)!, /New thread/)
  await assert.rejects(office.chat(artist, 'password=secret'), /credentials/)
  await assert.rejects(office.chat(artist, 'a'.repeat(4001)), /4000/)
  assert.equal(office.missions.length, 0)
})

test('private or malformed model responses stay out of chat and published recommendations', async () => {
  const office = new Dispatch(undefined, async (_, prompt) => JSON.stringify({
    reply: prompt, nominee: 'Luna', reason: 'password=private',
  }))
  await assert.rejects(office.chat(artist, 'Hello'), /valid answer/)
  assert.equal(office.chatAgent, undefined)
  await office.vote(artist, priority)
  assert.equal(office.election.state?.status, 'failed')
  assert.doesNotMatch(JSON.stringify(office.election.state), /password|Nominate one|dreamy illustrator/)
  const failed = new Dispatch(undefined, async () => { throw new Error('private process output') })
  await assert.rejects(failed.chat(artist, 'Hello'), /local model could not reply/)
  assert.equal(failed.busy, false)
})

test('project review permits read-only replies and blocks staffing changes', async () => {
  const office = new Dispatch(undefined, async () => reply)
  office.missions = [{ id: 'm', title: 'Review', status: 'review', started: 1, events: [] }]
  assert.deepEqual(await office.chat(artist, 'Hello'), JSON.parse(reply))
  assert.throws(() => office.vote(artist, priority), /review/)
  assert.throws(() => office.changeRoster({ action: 'remove', id: artist }), /review/)
  assert.equal(office.missions[0].status, 'review')
  assert.deepEqual(office.roster.removed, [])
})

test('only the nominated specialist can be removed after all six leads, Atlas and a fresh approval', async (t) => {
  const directory = fixture(t)
  const calls: string[] = []
  const run: Run = async (_, prompt) => {
    calls.push(prompt)
    if (calls.length === 1) return nominate
    if (calls.length === 2) return keep
    return remove
  }
  const office = new Dispatch(directory, run)
  const active: (string | undefined)[] = []
  office.subscribe(() => active.push(office.election.state?.active))
  const result = office.vote('office:byte', priority)
  const vote = office.election.state!
  assert.throws(() => office.decideVote(vote.id, 'approve'))
  assert.throws(() => office.changeRoster({ action: 'remove', id: artist }))
  await assert.rejects(office.start('Occupied'))
  await result
  assert.equal(vote.status, 'pending')
  assert.equal(vote.nominee, artist)
  assert.equal(vote.decision?.choice, 'remove')
  assert.deepEqual(active, ['office:byte', ...leads.map((a) => a.id), atlas.id, undefined])
  assert.deepEqual(vote.ballots.map(({ by }) => by), leads.map((a) => a.id))
  assert.equal(calls.length, leads.length + 2)
  for (const [i, lead] of leads.entries()) {
    assert.ok(calls[i + 1].includes(lead.voice))
    assert.doesNotMatch(calls[i + 1], /Coverage checked|release needs new icons/)
  }
  assert.match(calls.at(-1)!, /release needs new icons.*Coverage checked/)
  assert.deepEqual(readdirSync(directory), [])
  assert.deepEqual(office.roster.removed, [])
  assert.throws(() => office.vote(atlas.id, priority))
  assert.throws(() => office.changeRoster({ action: 'remove', id: artist }))
  await assert.rejects(office.start('Do something'), /staffing/)
  assert.throws(() => office.decideVote('stale', 'approve'))
  office.decideVote(vote.id, 'approve')
  assert.equal(vote.status, 'approved')
  assert.deepEqual(loadRoster(directory).removed, [artist])
  assert.throws(() => office.decideVote(vote.id, 'approve'))
  office.changeRoster({ action: 'restore', id: artist })
  assert.deepEqual(loadRoster(directory).removed, [])
  assert.throws(() => new Dispatch(directory, run).decideVote(vote.id, 'approve'))
})

test('a rejection, an Atlas veto or a changed roster cannot remove a nominee', async (t) => {
  const directory = fixture(t)
  let final = keep
  const office = new Dispatch(directory, async (_, prompt) => {
    if (prompt.includes('Nominate one')) return nominate
    return prompt.includes('As orchestrator') ? final : remove
  })
  await office.vote(artist, priority)
  assert.equal(office.election.state!.status, 'retained')
  assert.throws(() => office.decideVote(office.election.state!.id, 'approve'))
  final = remove
  await office.vote(artist, priority)
  const previous = office.election.state!.id
  office.decideVote(previous, 'reject')
  await office.vote(artist, priority)
  assert.throws(() => office.decideVote(previous, 'approve'))
  const next = office.election.state!.id
  saveRoster(office.roster, { action: 'remove', id: 'office:iris' }, directory)
  assert.throws(() => office.decideVote(next, 'approve'), /changed/)
  assert.deepEqual(loadRoster(directory).removed, ['office:iris'])
  assert.deepEqual(office.roster.removed, [])
})

test('disabled agents, leads, Atlas and sole remaining specialists are never eligible', async (t) => {
  const directory = fixture(t)
  let nominee = 'Milo'
  const prompts: string[] = []
  const office = new Dispatch(directory, async (_, prompt) => {
    prompts.push(prompt)
    return JSON.stringify({ nominee, reason: 'Free capacity.' })
  })
  for (const id of [artist, 'office:iris']) office.changeRoster({ action: 'remove', id })
  assert.throws(() => office.vote(artist, priority), /enabled/)
  for (nominee of ['Luna', 'Milo', 'Pixel', 'Atlas']) {
    await office.vote('office:byte', priority)
    assert.equal(office.election.state?.status, 'failed')
    assert.equal(office.election.state?.nominee, undefined)
    assert.doesNotMatch(prompts.at(-1)!, /"name":"(?:Luna|Milo|Pixel|Atlas)"/)
  }
  assert.deepEqual(office.roster.removed, [artist, 'office:iris'])
})

test('stopping a vote discards late replies and a malformed ballot cannot become a decision', async () => {
  let phase = 0
  const office = new Dispatch(undefined, async () => phase++ === 0 ? nominate : '{"reason":"missing choice"}')
  const result = office.vote(artist, priority)
  const vote = office.election.state!
  assert.throws(() => office.election.cancel('stale'))
  office.election.cancel(vote.id)
  await result
  assert.equal(vote.status, 'cancelled')
  assert.equal(vote.nominee, undefined)
  assert.equal(office.busy, false)
  phase = 0
  await office.vote(artist, priority)
  const second = office.election.state!
  assert.equal(second.status, 'failed')
  assert.equal(second.ballots.length, 0)
  assert.equal(second.decision, undefined)
  assert.equal(second.active, undefined)
  assert.equal(office.busy, false)
})

test('the local API streams only chat activity, cancels a disconnected turn and rejects mixed actions', async (t) => {
  let turn = 0
  const office = new Dispatch(undefined, async (_, prompt, signal) => {
    if (turn++ === 0) await once(signal, 'abort')
    if (prompt.includes('Nominate one')) return nominate
    if (prompt.includes('read-only conversation')) return reply
    return remove
  })
  const api = createApi(() => office, async () => undefined)
  const server = createServer((req, res) => void api(req, res, () => res.end()))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port
  const headers = { origin, 'X-Agent-Office': '1', 'Content-Type': 'application/json' }
  const url = origin + '/api/atlas'
  const post = (value: unknown, signal?: AbortSignal) =>
    fetch(url, { headers, method: 'POST', body: JSON.stringify(value), signal })
  const chat = { agent: artist, message: 'Private sketch' }
  assert.equal((await post({ chat, roster: { action: 'remove', id: artist } })).status, 400)
  assert.equal((await post({ vote: 'start' })).status, 400)
  const stream = await fetch(url, { headers: { ...headers, accept: 'application/x-ndjson' } })
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
  await reader.read()
  const abort = new AbortController()
  const sending = post({ chat }, abort.signal)
  const frame = (await reader.read()).value!
  assert.equal(JSON.parse(frame).chatAgent, artist)
  assert.doesNotMatch(frame, /Private sketch|read-only conversation|dreamy illustrator/)
  assert.equal((await post({ vote: { action: 'start', by: artist, priority } })).status, 409)
  abort.abort()
  await assert.rejects(sending)
  assert.equal(JSON.parse((await reader.read()).value!).chatAgent, undefined)
  await reader.cancel()
  assert.deepEqual(await (await post({ chat })).json(), JSON.parse(reply))
  const get = async (): Promise<OfficeState> => (await fetch(url, { headers })).json()
  const state = await get()
  assert.equal(state.chatAgent, undefined)
  assert.doesNotMatch(JSON.stringify(state), /Private sketch|test the checkout/)
  assert.equal((await post({ chat: { agent: artist, clear: true } })).status, 200)
  const { id } = await (await post({ vote: { action: 'start', by: artist, priority } })).json()
  assert.equal((await get()).vote?.status, 'pending')
  assert.equal((await post({ vote: { action: 'reject', id } })).status, 200)
  assert.equal((await post({ vote: { action: 'approve', id } })).status, 409)
  assert.deepEqual(office.roster.removed, [])
})
