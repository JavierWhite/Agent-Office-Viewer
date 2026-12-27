import { crew, type Member } from '../src/data/crew.ts'
import type { Roster } from '../src/types/atlas.ts'
import { isToolId, type ToolEvent, type ToolId, type ToolSnapshot, type ToolStatus } from '../src/types/agentTools.ts'
import { OfficeMcp } from './officeMcp.ts'
import { LocalTaskError } from './runner.ts'

type Slot = { status: ToolStatus; client?: OfficeMcp; connecting?: Promise<void> }
const key = (id: string, tool: ToolId) => id + '/' + tool

// Only office-owned handlers run here. A project declaration cannot supply a command.
// The model receives read-only results and never obtains direct access to the server.
function capacity() {
  return crew.filter(a => a.rank === 'lead').map(lead =>
    lead.department + ': ' + crew.filter(a => a.parentAgentId === lead.id).length + ' staffed specialists'
  ).join(', ')
}
function review(brief: string) {
  const checks = ['Check acceptance criteria and report unverified work.']
  if (/\b(test|tests|bug|fix|regression)\b/i.test(brief)) checks.push('Cover the original failure and a successful case.')
  if (/\b(ui|layout|screen|accessibility|mobile)\b/i.test(brief)) checks.push('Check keyboard access, contrast and phone layout.')
  if (/\b(rollout|deploy|release|migration)\b/i.test(brief)) checks.push('Identify a rollback path and a post-release check.')
  return checks.join(' ')
}

export class AgentTools {
  private slots = new Map<string, Slot>()
  private events: ToolEvent[] = []
  private started = Date.now()
  private changed: () => void
  constructor(changed: () => void) { this.changed = changed }

  snapshot(): ToolSnapshot {
    return { started: this.started, states: Array.from(this.slots.values(), s => ({ ...s.status })), events: this.events.slice() }
  }
  get busy() {
    return Array.from(this.slots.values()).some(({ status: s }) =>
      s.checking || s.executing || s.inUse || s.state === 'connecting')
  }
  private log({ id, tool }: ToolStatus, event: ToolEvent['event']) {
    this.events.unshift({ id, tool, event, at: Date.now() })
    this.events.length = Math.min(this.events.length, 80)
  }
  private connect(slot: Slot) {
    const s = slot.status
    const tool = s.tool
    if (tool !== 'office-utils' && tool !== 'office_portraits') return
    s.state = 'connecting'
    s.since = Date.now()
    const lost = () => {
      if (slot.client !== client) return
      slot.client = undefined
      s.state = 'disconnected'
      s.since = Date.now()
      this.log(s, 'disconnected')
      this.changed()
    }
    const client = slot.client = new OfficeMcp(tool, lost)
    slot.connecting = client.connect().then(() => {
      if (client !== slot.client) return
      s.state = 'connected'
      s.since = Date.now()
      this.log(s, 'connected')
      this.changed()
    }, lost)
  }
  reconcile(roster: Roster) {
    const wanted = new Set<string>()
    for (const a of crew) for (const tool of roster.access?.[a.id] ?? []) {
      const k = key(a.id, tool)
      wanted.add(k)
      if (this.slots.has(k)) continue
      const slot: Slot = { status: { id: a.id, tool, since: Date.now(), state: 'ready',
        uses: 0, executing: 0, checking: false, inUse: 0 } }
      this.slots.set(k, slot)
      this.log(slot.status, 'enabled')
      this.connect(slot)
    }
    for (const [k, slot] of this.slots) if (!wanted.has(k)) {
      this.log(slot.status, roster.removed.includes(slot.status.id) ? 'suspended' : 'disabled')
      this.slots.delete(k)
      this.stop(slot)
    }
  }
  private stop(slot: Slot) {
    const client = slot.client
    slot.client = undefined
    client?.close()
  }
  close() {
    for (const slot of this.slots.values()) this.stop(slot)
    this.slots.clear()
  }
  private async execute(slot: Slot, brief: string, qa: boolean) {
    const s = slot.status
    if (s.tool === 'team-capacity') return capacity()
    if (s.tool === 'task-review') return review(brief)
    if (!slot.client || s.state !== 'connected' || s.tool !== 'office-utils') throw new Error()
    return slot.client.call(qa ? 'get_review_checklist' : 'get_office_time')
  }
  async inspect(id: string, tool: unknown, action: unknown) {
    const slot = isToolId(tool) ? this.slots.get(key(id, tool)) : undefined
    if (!slot) throw new LocalTaskError('Enable this tool for the selected agent first.')
    const s = slot.status
    if (action === 'retry' && s.state === 'disconnected') {
      this.connect(slot)
      this.changed()
      return
    }
    if (action !== 'check' || s.checking || s.executing || s.tool === 'office_portraits' ||
        (s.state !== 'ready' && s.state !== 'connected')) throw new LocalTaskError('This tool cannot be checked right now.')
    s.checking = true
    this.changed()
    try {
      await this.execute(slot, 'Check a test case.', false)
      if (this.slots.get(key(id, s.tool)) !== slot) return
      s.checkedAt = Date.now()
      this.log(s, 'checked')
    } catch {
      throw new LocalTaskError('The read-only tool check failed.')
    } finally {
      s.checking = false
      this.changed()
    }
  }

  // Capture grants at the turn boundary. Recheck ownership after every await
  // so a revoked or replaced tool can never inject a late result.
  run(agent: Member, brief: string, signal: AbortSignal, send: (context: string) => Promise<string>) {
    signal.throwIfAborted()
    const slots = Array.from(this.slots.values()).filter(s => s.status.id === agent.id &&
      s.status.tool !== 'office_portraits' && s.status.state !== 'disconnected')
    if (!slots.length) return send('')
    return this.enrich(slots, agent, brief, signal, send)
  }
  private async enrich(slots: Slot[], agent: Member, brief: string, signal: AbortSignal,
    send: (context: string) => Promise<string>) {
    const results: [Slot, string][] = []
    const current = (slot: Slot) => this.slots.get(key(agent.id, slot.status.tool)) === slot
    const qa = agent.department === 'QA' || agent.department === 'Security Reviewer'
    for (const slot of slots) {
      const s = slot.status
      if (s.state === 'connecting') await slot.connecting
      signal.throwIfAborted()
      if (!current(slot) || s.state === 'disconnected') continue
      s.executing++
      this.changed()
      try {
        const text = await this.execute(slot, brief, qa)
        if (current(slot)) results.push([slot, text])
      } catch {
        if (current(slot) && slot.client) {
          this.stop(slot)
          s.state = 'disconnected'
          s.since = Date.now()
          this.log(s, 'disconnected')
        }
      } finally {
        s.executing--
        this.changed()
      }
    }
    signal.throwIfAborted()
    const used = results.filter(([slot]) => current(slot))
    for (const [slot] of used) {
      const s = slot.status
      s.uses++
      s.inUse++
      s.usedAt = Date.now()
      s.operation = s.tool === 'office-utils' ? qa ? 'get_review_checklist' : 'get_office_time' : s.tool
      this.log(s, 'used')
    }
    if (!used.length) return send('')
    this.changed()
    try {
      return await send('Read-only office context: ' + JSON.stringify(used.map(([, text]) => text)))
    } finally {
      for (const [slot] of used) slot.status.inUse--
      this.changed()
    }
  }
}
