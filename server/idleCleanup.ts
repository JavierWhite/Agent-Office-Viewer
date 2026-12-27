import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Agent } from '../src/types/agent.ts'
import { maxIdleMinutes, type IdlePolicy, type IdleSnapshot } from '../src/types/idleCleanup.ts'
import { LocalTaskError } from './runner.ts'
import { object } from './session.ts'

function policyFrom(value: unknown): IdlePolicy {
  const { enabled, minutes, scope } = object(value)
  if (typeof enabled !== 'boolean' || (scope !== 'custom' && scope !== 'all'))
    throw new LocalTaskError('Choose an idle cleanup scope and whether to enable it.')
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > maxIdleMinutes)
    throw new LocalTaskError('Idle time must be a whole number from 1 to 43,200 minutes.')
  return { enabled, minutes, scope }
}

// Persist the opt-in policy only. An idle timer requires continuous observations
// of a resident in this server process, never the age of an external session.
export class IdleCleanup {
  private file?: string
  private policy: IdlePolicy = { enabled: false, minutes: 60, scope: 'custom' }
  private issue?: string
  private checkedAt?: number
  private paused = false
  private since = new Map<string, number>()
  private candidates: IdleSnapshot['candidates'] = []

  constructor(directory?: string) {
    if (!directory) return
    this.file = join(directory, 'idle-cleanup.json')
    try {
      if (existsSync(this.file)) this.policy = policyFrom(JSON.parse(readFileSync(this.file, 'utf8')))
    } catch {
      this.issue = 'Could not read idle cleanup settings. Cleanup is off until you save again.'
    }
  }

  configure(value: unknown) {
    const policy = policyFrom(value)
    if (this.file) {
      try {
        writeFileSync(this.file + '.tmp', JSON.stringify(policy), { mode: 0o600 })
        renameSync(this.file + '.tmp', this.file)
      } catch {
        throw new LocalTaskError('Could not save idle cleanup settings. The previous policy is still in effect.')
      }
    }
    this.policy = policy
    this.issue = undefined
    this.checkedAt = undefined
    this.paused = false
    this.since.clear()
    this.candidates = []
  }

  snapshot(): IdleSnapshot {
    return { policy: { ...this.policy }, checkedAt: this.checkedAt, paused: this.paused,
      candidates: this.candidates.map(c => ({ ...c })), issue: this.issue }
  }

  touch(id: string) {
    if (this.since.delete(id)) this.candidates = this.candidates.filter(c => c.id !== id)
  }

  tick(agents: Agent[], busy: boolean): string[] {
    if (!this.policy.enabled) return []
    const now = Date.now()
    // The office checks every ten seconds. Sleep, missed heartbeats and
    // backward clock changes invalidate the current observation window.
    if (this.checkedAt === undefined || now < this.checkedAt || now - this.checkedAt > 15_000 || busy)
      this.since.clear()
    this.checkedAt = now
    this.paused = busy
    this.candidates = []
    if (busy) return []

    const leads = new Set(agents.filter(a => a.rank === 'lead' && a.id.startsWith('office:')).map(a => a.id))
    const teams = new Map<string, Agent[]>()
    const seen = new Set<string>()
    const next = new Map<string, number>()
    for (const a of agents) {
      const lead = a.parentAgentId
      if (a.rank !== 'worker' || !lead || !leads.has(lead) || !a.id.startsWith('office:')) continue
      if (seen.has(a.id)) {
        this.since.clear()
        return []
      }
      seen.add(a.id)
      const team = teams.get(lead) ?? []
      team.push(a)
      teams.set(lead, team)
    }
    for (const team of teams.values()) {
      if (team.length < 2) continue
      const eligible = team.filter(a =>
        (this.policy.scope === 'all' || a.id.startsWith('office:custom-')) &&
        a.status === 'idle' && !a.chatting && !a.visitLead && !a.runtimeStatus && !a.runtimeTask)
      let keep: Agent | undefined
      for (const a of eligible) {
        const start = this.since.get(a.id) ?? now
        next.set(a.id, start)
        if (!keep || start > next.get(keep.id)!) keep = a
      }
      for (const a of eligible) {
        // Protect the most recently active specialist if everyone qualifies.
        // On a tie the first roster member keeps the seat.
        if (eligible.length === team.length && a === keep) continue
        const remaining = next.get(a.id)! + this.policy.minutes * 60_000 - now
        this.candidates.push({ id: a.id, name: a.name, remainingSeconds: Math.max(0, Math.ceil(remaining / 1000)) })
      }
    }
    this.since = next
    this.candidates.sort((a, b) => a.remainingSeconds - b.remainingSeconds)
    return this.candidates.filter(c => !c.remainingSeconds).map(c => c.id)
  }
}
