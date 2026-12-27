import { DatabaseSync } from 'node:sqlite'
import { field, nativeAgent, object, parse, publicModel, software } from './session.ts'
import type { Agent, RuntimeStatus } from '../src/types/agent.ts'
import { snapshotLimits, type Source } from '../src/types/feed.ts'

function idleStatus(value: unknown): RuntimeStatus {
  const raw = field(value)
  const outcome = field(parse(raw).type) || raw
  if (/^(cancelled|canceled|aborted|interrupted)$/i.test(outcome)) return 'cancelled'
  if (/error|fail/i.test(outcome)) return 'failed'
  if (/question|permission|wait/i.test(outcome)) return 'waiting'
  if (/^(completed|complete|success|succeeded|done|stop|end_turn)$/i.test(outcome)) return 'completed'
  return 'unknown'
}

export function openCodeAgents(path: string, since: number, now: number, source?: Source, deep = false): Agent[] {
  const limit = deep ? snapshotLimits.OpenCode : 24
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    db.exec('BEGIN')
    const v2 = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='session_v2'").get()
    const eligible = `FROM ${v2 ? 'session_v2' : 'session'} s WHERE s.time_archived IS NULL AND s.time_updated>=?`
    const recent = `${eligible} ORDER BY s.time_updated DESC LIMIT ?`
    // Select the classic session IDs first so an unindexed sort cannot look
    // up messages for sessions that ultimately fall outside the sample.
    const query = v2
      ? `SELECT id,parent_id,model,agent,time_updated,time_busy,time_idle,idle_outcome ${recent}`
      : `SELECT s.id,s.parent_id,s.time_updated,
          (SELECT m.data FROM message m WHERE m.session_id=s.id ORDER BY m.time_created DESC LIMIT 1) AS last
        FROM (SELECT id,parent_id,time_updated ${recent}) s ORDER BY s.time_updated DESC`
    const rows = db.prepare(query).all(since, limit)
    // Check for a further eligible session in the same snapshot. The probe
    // needs neither a sort nor another session's message or identifying fields.
    const more = source && rows.length === limit && db.prepare(`SELECT 1 ${eligible} LIMIT 1 OFFSET ?`).get(since, limit)
    db.exec('COMMIT')
    if (source && more) source.coverage = `newest ${limit} sessions only`
    if (v2) {
      return rows.map((row) => {
        const model = parse(String(row.model))
        const busy = Number(row.time_busy) > Number(row.time_idle)
        return nativeAgent(
          {
            id: field(row.id),
            parent: field(row.parent_id),
            role: field(row.agent),
            harness: 'OpenCode',
            model: publicModel(model.id) || publicModel(model.modelID),
            provider: field(model.providerID),
            runtimeStatus: busy ? 'running' : idleStatus(row.idle_outcome),
            updatedAt: Number(row.time_updated),
          },
          now,
        )
      })
    }
    return rows.map((row) => {
      const msg = parse(String(row.last))
      const model = object(msg.model)
      const done = object(msg.time).completed && msg.finish !== 'tool-calls'
      const runtimeStatus = msg.error
        ? object(msg.error).name === 'MessageAbortedError' ? 'cancelled' : 'failed'
        : done ? idleStatus(msg.finish) : msg.role || msg.id || msg.finish ? 'running' : 'unknown'
      return nativeAgent(
        {
          id: field(row.id),
          parent: field(row.parent_id),
          harness: 'OpenCode',
          role: field(msg.agent),
          tool: software(msg.tool),
          model: publicModel(msg.modelID) || publicModel(model.modelID),
          provider: field(msg.providerID) || field(model.providerID),
          runtimeStatus,
          updatedAt: Number(row.time_updated),
        },
        now,
      )
    })
  } finally {
    db.close()
  }
}
