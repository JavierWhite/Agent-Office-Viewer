import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaults, leads } from '../src/data/crew.ts'
import { localModel, localModels, managerModel, tools, type Roster, type AgentProfile } from '../src/types/atlas.ts'
import { LocalTaskError } from './runner.ts'
import { object, publicField } from './session.ts'
import { isToolId } from '../src/types/agentTools.ts'

const validRole = (s: unknown): s is string =>
  typeof s === 'string' && !!publicField(s.trim(), /^[\p{L}\d][\p{L}\d +#&/.-]*$/u, 50)

function profile(id: string, value: unknown): AgentProfile {
  const data = object(value)
  const { role, skills, deployment, model } = data
  const harness = tools.find(h => h === data.harness)
  if (!validRole(role) || !harness) throw new LocalTaskError('Choose a supported harness and a short role without commands or secrets.')
  if (!Array.isArray(skills) || skills.length > 24 || !skills.every(validRole))
    throw new LocalTaskError('Use up to 24 skill labels of 1–50 characters. Leave out commands and secrets.')
  const clean = skills.map(s => s.trim())
  if (new Set(clean.map(s => s.toLowerCase())).size !== clean.length)
    throw new LocalTaskError('Each skill must be unique.')
  if (typeof model !== 'string' ||
      !(deployment === 'auto' && model === localModel ||
        deployment === 'local' && localModels.includes(model) ||
        deployment === 'cloud' && id === 'office:atlas' && harness === 'Codex' && model === managerModel))
    throw new LocalTaskError('Choose a supported local model. Hosted planning requires Atlas with Codex.')
  return { role: role.trim(), skills: clean, harness, deployment, model }
}

function checkRoster(value: Roster): Roster {
  const { additions, removed } = value
  if (!Array.isArray(additions) || !Array.isArray(removed)) throw new LocalTaskError('Invalid roster.')
  const workers = defaults.filter((a) => a.rank === 'worker').map((a) => ({ id: a.id, lead: a.parentAgentId }))
  const names = new Set(defaults.map((a) => a.name.toLowerCase()))
  for (const a of additions) {
    if (!a || typeof a.id !== 'string' || !/^office:custom-[a-f0-9-]{36}$/.test(a.id) ||
        workers.some((w) => w.id === a.id) || !tools.includes(a.harness) || !leads.some((l) => l.id === a.lead))
      throw new LocalTaskError('Choose an existing lead and supported harness.')
    if (typeof a.name !== 'string' || !/^[A-Za-z][A-Za-z0-9 -]{0,23}$/.test(a.name) ||
        names.has(a.name.toLowerCase()))
      throw new LocalTaskError('Choose a unique name with up to 24 letters, digits, spaces or hyphens.')
    if (typeof a.role !== 'string' || !/^[\p{L}\d][\p{L}\d +#&/-]{0,49}$/u.test(a.role))
      throw new LocalTaskError('Enter a short role, such as UI Artist.')
    names.add(a.name.toLowerCase())
    workers.push({ id: a.id, lead: a.lead })
  }
  if (removed.some((id) => !workers.some((w) => w.id === id)) || new Set(removed).size !== removed.length)
    throw new LocalTaskError('Only active specialists can be removed.')
  for (const lead of leads) {
    if (!workers.some((a) => a.lead === lead.id && !removed.includes(a.id)))
      throw new LocalTaskError('Each lead needs a specialist to receive assignments. Add a replacement first.')
  }
  const ids = new Set([...defaults, ...additions].map(a => a.id))
  const checked: Roster = { additions, removed }
  if (value.access) {
    for (const [id, grants] of Object.entries(value.access)) {
      if (!ids.has(id) || !Array.isArray(grants) || !grants.every(isToolId) || new Set(grants).size !== grants.length)
        throw new LocalTaskError('Invalid tool access in the office roster.')
    }
    checked.access = value.access
  }
  if (!value.profiles) return checked
  const profiles: Record<string, AgentProfile> = {}
  for (const [id, entry] of Object.entries(value.profiles)) {
    if (!ids.has(id)) throw new LocalTaskError('Unknown office agent.')
    profiles[id] = profile(id, entry)
  }
  return { ...checked, profiles }
}

export function loadRoster(directory?: string): Roster {
  if (directory) {
    const path = join(directory, 'roster.json')
    if (existsSync(path)) return checkRoster(JSON.parse(readFileSync(path, 'utf8')))
  }
  return { additions: [], removed: [] }
}

export function saveRoster(roster: Roster, change: unknown, directory?: string) {
  const data = object(change)
  const next = structuredClone(roster)
  if (data.action === 'profile') {
    const id = data.id
    if (typeof id !== 'string' || ![...defaults, ...next.additions].some(a => a.id === id) || next.removed.includes(id))
      throw new LocalTaskError('Select an active office agent.')
    const expected = data.expected == null ? null : profile(id, data.expected)
    if (JSON.stringify(expected) !== JSON.stringify(next.profiles?.[id] ?? null))
      throw new LocalTaskError('This profile changed elsewhere. Close and reopen the editor.')
    next.profiles ??= {}
    if (data.profile === null) delete next.profiles[id]
    else next.profiles[id] = profile(id, data.profile)
  } else if (data.action === 'remove' && typeof data.id === 'string') next.removed.push(data.id)
  else if (data.action === 'restore' && typeof data.id === 'string' && next.removed.includes(data.id))
    next.removed = next.removed.filter((id) => id !== data.id)
  else if (data.action === 'add') {
    const name = typeof data.name === 'string' ? data.name.trim() : ''
    const role = typeof data.role === 'string' ? data.role.trim() : ''
    if (!validRole(role) || !publicField(name, /^[A-Za-z][A-Za-z0-9 -]*$/, 24))
      throw new LocalTaskError('Use a short public name and role without commands or secrets.')
    const harness = tools.find((tool) => tool === data.harness)
    if (!harness || typeof data.lead !== 'string')
      throw new LocalTaskError('Choose an existing lead and supported harness.')
    next.additions.push({ name, role, lead: data.lead, harness, id: 'office:custom-' + randomUUID() })
  } else throw new LocalTaskError('Unknown roster operation.')
  return commitRoster(next, directory)
}

// Windows may briefly deny replacing a file while a reader is closing it.
// Keep the synchronous commit boundary and never unlink the previous snapshot.
export function replaceSnapshot(temporary: string, file: string, replace = renameSync) {
  for (let delay = 2; ; delay *= 2) {
    try {
      replace(temporary, file)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (process.platform !== 'win32' || delay > 32 || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? ''))
        throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay)
    }
  }
}

export function commitRoster(value: Roster, directory?: string) {
  const next = checkRoster(value)
  if (directory) {
    const file = join(directory, 'roster.json')
    writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    replaceSnapshot(file + '.tmp', file)
  }
  return next
}
