import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sessionDefaults, type OfficeSession, type SessionOptions } from '../src/types/sessionOptions.ts'
import type { Dispatch } from './dispatch.ts'
import { LocalTaskError } from './runner.ts'
import { SystemMonitor } from './systemReport.ts'
import { usageReader } from './usage.ts'
import type { UsageScope } from './usageEvents.ts'

function options(value: unknown): SessionOptions | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const v = value as Record<string, unknown>
  // Four-field preferences predate system reporting. They never grant access.
  if (Object.keys(v).some(key => !Object.hasOwn(sessionDefaults, key)) ||
      ('system' in v && typeof v.system !== 'boolean') || typeof v.history !== 'boolean' || typeof v.metrics !== 'boolean' ||
      typeof v.efficientLeads !== 'boolean' || typeof v.remember !== 'boolean') return
  return { history: v.history, metrics: v.metrics, system: v.system === true, efficientLeads: v.efficientLeads, remember: v.remember }
}

// One desktop or web window joins the same live office as the others. A new
// window after the last disconnect starts a private session only when idle.
export class OfficeSessions {
  private file?: string
  private lastWindow?: string
  private readonly clients = new Set<() => void>()
  readonly system = new SystemMonitor()
  private defaults = sessionDefaults
  restoredReview = false
  state: OfficeSession
  scope: UsageScope
  readUsage: ReturnType<typeof usageReader>

  constructor(directory?: string) {
    if (directory) {
      this.file = join(directory, 'session-options.json')
      if (existsSync(this.file)) {
        try {
          const saved = options(JSON.parse(readFileSync(this.file, 'utf8')))
          if (saved?.remember) this.defaults = saved
        } catch {
          // Corrupt or unreadable preferences cannot authorize persistent writes.
          console.warn('Office session choices unavailable. Using session-only defaults.')
        }
      }
    }
    this.state = { ...this.defaults, revision: 0, started: Date.now() }
    this.scope = { started: this.state.started, persist: this.state.metrics, events: [] }
    this.readUsage = usageReader(undefined, undefined, this.scope)
  }

  attach(office: Dispatch) {
    if (office.sessionLocked && !this.state.history) {
      // Don't hide a previously saved, undecided proposal.
      this.restoredReview = true
      // The API exposes just this review while older reports stay private.
    } else {
      try {
        office.setHistoryMode(this.state.history)
      } catch {
        // A damaged history must never be replaced by an empty report list.
        this.defaults = sessionDefaults
        this.state = { ...this.state, ...sessionDefaults, warning: 'Saved reports could not be opened. History remains off.' }
        this.scope.persist = false
      }
    }
  }

  reviewEnded(office: Dispatch) {
    if (this.restoredReview && !office.sessionLocked) {
      this.restoredReview = false
      this.apply(office, { ...this.state, history: false })
    }
  }

  subscribe(send: () => void = () => {}) {
    this.clients.add(send)
    this.system.setActive(this.state.system)
    return () => {
      this.clients.delete(send)
      if (!this.clients.size) this.system.setActive(false)
    }
  }

  open(office: Dispatch, id: unknown) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id))
      throw new LocalTaskError('Invalid office window.')
    if (id !== this.lastWindow && !this.clients.size && !office.sessionLocked)
      this.apply(office, this.defaults, true)
    this.lastWindow = id
    return this.state
  }

  update(office: Dispatch, raw: Record<string, unknown>) {
    const { revision, ...fields } = raw
    const next = options(fields)
    if (!next) throw new LocalTaskError('Choose a value for each session option.')
    if ((revision !== undefined || next.system) && revision !== this.state.revision)
      throw new LocalTaskError('Session choices changed in another window. Review them again.')
    try {
      return this.save(office, next)
    } catch (error) {
      // A failed preference write or a locked workflow cannot extend consent.
      if (!this.state.system || next.system) throw error
      this.defaults = { ...this.defaults, system: false }
      this.system.setActive(false)
      this.state = {
        ...this.state, system: false, revision: this.state.revision + 1,
        warning: 'System reporting stopped. Other changes were not saved. Retry saving before a restart or earlier permissions may return.',
      }
      for (const send of this.clients) send()
      return this.state
    }
  }

  private save(office: Dispatch, next: SessionOptions) {
    const sameWorkflow = next.history === this.state.history && next.metrics === this.state.metrics &&
      next.efficientLeads === this.state.efficientLeads && next.remember === this.state.remember
    if (office.sessionLocked && !sameWorkflow)
      throw new LocalTaskError('Finish the active task, chat, vote or review before changing other session options.')
    if (office.sessionLocked && next.system === this.state.system) return this.state
    if (next.history && !sameWorkflow) office.prepareHistory()
    if (this.file && (next.remember || existsSync(this.file))) {
      const tmp = this.file + '.' + randomUUID() + '.tmp'
      try {
        mkdirSync(dirname(this.file), { recursive: true })
        writeFileSync(tmp, JSON.stringify(next.remember ? next : sessionDefaults), { mode: 0o600, flag: 'wx' })
        renameSync(tmp, this.file)
      } catch {
        try { unlinkSync(tmp) } catch { /* the temporary file may not exist */ }
        throw new LocalTaskError('Could not save session choices. Check local office storage.')
      }
    }
    this.defaults = next.remember ? next : sessionDefaults
    if (sameWorkflow && this.state.system !== next.system) {
      // Changing only reporting must also work during an active task. Leave
      // the current usage scope, task approvals and private history intact.
      this.state = { ...this.state, system: next.system, warning: undefined, revision: this.state.revision + 1 }
      this.system.setActive(next.system && this.clients.size > 0)
      for (const send of this.clients) send()
    } else this.apply(office, next)
    return this.state
  }

  private apply(office: Dispatch, next: SessionOptions, fresh = false) {
    const started = fresh ? Date.now() : this.state.started
    const warning = fresh ? this.state.warning : undefined
    this.state = { ...next, revision: this.state.revision + 1, started, ...(warning && { warning }) }
    this.scope = { persist: next.metrics, started, events: fresh ? [] : this.scope.events }
    this.readUsage = usageReader(undefined, undefined, this.scope)
    this.system.setActive(next.system && this.clients.size > 0)
    office.setHistoryMode(next.history, fresh)
  }
}
