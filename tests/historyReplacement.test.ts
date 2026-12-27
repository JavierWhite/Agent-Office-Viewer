import assert from 'node:assert/strict'
import fs, { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Dispatch } from '../server/dispatch.ts'
import type { Mission } from '../src/types/atlas.ts'

test('history survives repeated atomic replacements and a persistent Windows reader lock', t => {
  const dir = mkdtempSync(join(tmpdir(), 'office-replace-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'history.json')
  const office = new Dispatch(dir)
  const report: Mission = {
    id: 'saved', title: 'Synthetic report', started: 1, ended: 2, status: 'done',
    events: [{ kind: 'result', at: 2, by: 'office:atlas', text: 'Complete.' }],
  }
  office.missions = [report]
  const move = (action: 'clear' | 'restore') => office.changeHistory({ action, ids: [report.id] })
  move('clear')
  const hidden = [{ ...report, archived: true }]
  const previous = openSync(file, 'r')
  try {
    // Windows can deny the replacement until the reader closes. Either result
    // must preserve a complete history and match the in-memory decision.
    try { move('restore') } catch (error) {
      assert.equal(process.platform, 'win32')
      assert.match(String(error), /Could not save task history/)
      assert.deepEqual(office.missions, [])
    }
    assert.deepEqual(JSON.parse(readFileSync(previous, 'utf8')), hidden)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), office.missions.length ? [report] : hidden)
    assert.equal(existsSync(file + '.tmp'), false)
  } finally {
    closeSync(previous)
  }
  if (office.missions.length) move('clear')
  for (let i = 0; i < 40; i++) {
    const archived = i % 2 === 0
    move(archived ? 'restore' : 'clear')
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), archived ? [report] : hidden)
    assert.equal(existsSync(file + '.tmp'), false)
  }
  const reopened = new Dispatch(dir)
  reopened.changeHistory({ action: 'restore', ids: [report.id] })
  assert.deepEqual(reopened.missions, [report])
})

test('a short Windows rename lock retries the original atomic commit without publishing twice', t => {
  const dir = mkdtempSync(join(tmpdir(), 'office-rename-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const desk = new Dispatch(dir)
  desk.missions = [{ id: 'task', title: 'Fixture', status: 'done', started: 1, events: [] }]
  desk.changeHistory({ action: 'clear', ids: ['task'] })
  const rename = fs.renameSync
  let attempts = 0
  const replace = t.mock.method(fs, 'renameSync', (...args: Parameters<typeof rename>) => {
    if (++attempts < 3 && process.platform === 'win32') throw Object.assign(new Error('busy'), { code: 'EPERM' })
    return rename(...args)
  })
  syncBuiltinESMExports()
  t.after(() => { replace.mock.restore(); syncBuiltinESMExports() })
  let publishes = 0
  desk.subscribe(() => publishes++)
  desk.changeHistory({ action: 'restore', ids: ['task'] })
  assert.equal(attempts, process.platform === 'win32' ? 3 : 1)
  assert.equal(publishes, 1)
  assert.deepEqual(new Dispatch(dir).missions, desk.missions)
})
