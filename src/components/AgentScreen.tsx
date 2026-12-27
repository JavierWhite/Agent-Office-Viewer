import { useEffect, useMemo, useState } from 'react'
import { member } from '../data/crew'
import { monitorInfo } from '../engine/monitor'
import { AgentTools } from './AgentTools'
import { projectRequest, type AtlasController } from '../hooks/useAtlas'
import type { Agent } from '../types/agent'
import type { Change, Update } from '../types/atlas'
import { context, diff } from './diff'
import { Portrait } from './Portrait'
import { Icon } from './Icon'
import { displayPath } from '../engine/revisions'
import { PathMode } from './PathMode'
import { Status } from './Status'
import './screen.css'

interface Props {
  agent: Agent
  agents: Agent[]
  office: AtlasController
  live: boolean
  inspect: (agent: Agent) => void
}

const eventNames: Record<Update['kind'], string> = {
  start: 'Started',
  assign: 'Assigned',
  chat: 'Break room',
  work: 'Work submitted',
  result: 'Final answer',
  issue: 'Issue',
  stop: 'Stopped',
  file: 'File',
  test: 'Test',
  review: 'Review',
  swarm: 'Swarm',
  handoff: 'Management handoff',
}
const clock = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

export function AgentScreen({ agent, agents, office, live, inspect }: Props) {
  const id = agent.id
  const internal = live && !!member(id)
  const involved = (e: Update) => e.by === id || e.to === id
  const mission = internal
    ? office.missions.find((m) => m.events.some(involved) || m.active === id || m.parallel?.includes(id))
    : undefined
  const events = mission?.events.filter(involved) ?? []
  const brief = events.findLast((e) => e.kind === 'assign' && e.to === id)
  const delegated = events.filter((e) => e.by === id && e.kind === 'assign')
  const work = events.filter((e) => e.by === id && (e.kind === 'work' || e.kind === 'result'))
  const receipts = events.filter((e) => e.by === id && e.kind === 'file' && e.path)
  const activity = events
    .filter((e) => e.kind !== 'assign' && e.kind !== 'work' && e.kind !== 'result' && !e.path)
    .reverse()
  const allocation = mission?.allocations?.[id]
  const reviewing = mission?.status === 'running' || mission?.status === 'review'
  const editable =
    reviewing && mission.project && receipts.length && office.connected ? mission.id : undefined
  // Use a versioned response so switching agents or ending a review clears code immediately.
  const [retry, refresh] = useState(0)
  const revision = mission?.events.filter((event) => event.kind === 'file' && event.path).length
  const [absolute, setAbsolute] = useState(false)
  const version = editable ? [editable, id, mission?.status, revision, retry, absolute].join('/') : ''
  const [snapshot, save] = useState<{ version: string; files: Change[]; root?: string; error?: string }>()
  const [selected, choose] = useState('')
  useEffect(() => {
    if (!editable) {
      save(undefined)
      return
    }
    let current = true
    projectRequest<{ files: Change[]; root?: string }>({ action: 'screen', id: editable, agent: id, absolute })
      .then(({ files, root }) => {
        if (current) save({ version, files, root })
      })
      .catch((err) => {
        if (current)
          save({
            version,
            files: [],
            error: err instanceof Error ? err.message : 'Unable to read staged edits.',
          })
      })
    return () => {
      current = false
    }
  }, [editable, id, version, absolute])
  const response = version && snapshot?.version === version ? snapshot : undefined
  const pathFor = (path: string) => response?.root ? displayPath(response.root, path, absolute) : path
  const file =
    response?.files.find((f) => f.path === selected) ??
    response?.files.find((f) => f.path === receipts.at(-1)?.path) ??
    response?.files[0]
  const rows = useMemo(() => (file ? diff(file) : []), [file])
  const taskDate = mission && new Date(mission.started)
  const recipient = (who?: string) => agents.find((a) => a.id === who)
  const source = recipient(brief?.by)
  const archived = mission?.project && !reviewing
  return (
    <div className="agent-screen">
      <div className="screen-head">
        <Portrait agent={agent} size={44} />
        <div>
          <strong className="display">{agent.name}</strong>
          <small>{agent.role || agent.department}</small>
        </div>
        <Status value={agent.status} runtime={agent.runtimeStatus} />
      </div>
      <div className="screen-runtime">
        <div>
          <Icon name="terminal" size={16} />
          <strong>{agent.harness}</strong>
          <span>
            {!live ? 'Demo' : !internal ? 'External session' : office.connected ? 'Office' : 'Reconnecting'}
          </span>
        </div>
        <code>
          {live && (internal ? agent.status === 'working' ? 'Routed · ' : 'Configured or assigned · ' : 'Reported · ')}
          {agent.model || 'Unknown model'} · {agent.modelType}
          {reviewing && allocation && ' · ' + allocation.effort + ' effort'}
        </code>
        <small>Application · {monitorInfo(agent).application}</small>
      </div>
      {internal && <AgentTools office={office} id={id} screen />}
      {!internal ? (
        <section>
          <h4>{live ? 'Session activity' : 'Sample activity'}</h4>
          <p>
            {agent.tool
              ? (agent.status === 'working' ? 'Using ' : 'Last software · ') + agent.tool
              : 'Software not reported'}
          </p>
          {agent.updatedAt && <p>Last update · {new Date(agent.updatedAt).toLocaleString()}</p>}
          <p className="screen-muted">
            {live
              ? 'Only session metadata is available here. Project diffs appear for tasks assigned through Atlas.'
              : 'This is a demo agent. Switch to Live mode to follow assignments and file changes.'}
          </p>
        </section>
      ) : !mission ? (
        <section>
          <h4>{office.connected ? 'No recent assignment' : 'Connecting to Atlas…'}</h4>
          <p className="screen-muted">Assignments and staged changes appear here as {agent.name} works.</p>
        </section>
      ) : (
        <>
          {editable && (
            <section>
              <h4>{mission.status === 'running' ? 'Live changes' : 'Staged changes'}</h4>
              <PathMode absolute={absolute} select={setAbsolute} />
              {!response ? (
                <p role="status">Loading edits…</p>
              ) : response.error ? (
                <p role="alert">
                  {response.error}{' '}
                  <button type="button" className="underline" onClick={() => refresh((n) => n + 1)}>
                    Retry
                  </button>
                </p>
              ) : file ? (
                <div className="screen-patch">
                  <div className="screen-line">
                    <select
                      aria-label="Agent file"
                      value={file.path}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {response.files.map((f) => (
                        <option key={f.path} value={f.path}>
                          {pathFor(f.path)}
                        </option>
                      ))}
                    </select>
                    <b className="screen-plus">+{rows.filter((r) => r.mark === '+').length}</b>
                    <b className="screen-minus">-{rows.filter((r) => r.mark === '-').length}</b>
                  </div>
                  <div
                    className="screen-code"
                    key={file.path}
                    tabIndex={0}
                    role="region"
                    aria-label={'Changes to ' + pathFor(file.path)}
                  >
                    {file.before === null && <div className="screen-gap">New file</div>}
                    {context(rows).map((r, i) =>
                      typeof r === 'number' ? (
                        <div key={i} className="screen-gap">
                          {r} unchanged lines
                        </div>
                      ) : (
                        <div
                          key={i}
                          className={r.mark === '+' ? 'screen-plus' : r.mark === '-' ? 'screen-minus' : ''}
                        >
                          <span aria-hidden="true">{r.next ?? r.old}</span>
                          <b>{r.mark}</b>
                          <code>
                            {r.text.replace(/\r?\n$/, '')}
                            {!r.text.endsWith('\n') && <small> · No final newline</small>}
                          </code>
                        </div>
                      ),
                    )}
                  </div>
                </div>
              ) : (
                <p className="screen-muted">No changes remain staged for {agent.name}.</p>
              )}
            </section>
          )}
          <section className="screen-task">
            <div className="screen-line">
              <strong>{mission.project?.name || 'Atlas task'}</strong>
              <span>{mission.status}</span>
            </div>
            <h4>{mission.title}</h4>
            <time>{taskDate?.toLocaleString()}</time>
            {brief && (
              <div className="screen-brief">
                {source && (
                  <button type="button" onClick={() => inspect(source)}>
                    Assigned by {source.name} <Icon name="right" size={13} />
                  </button>
                )}
                <p>{brief.text}</p>
              </div>
            )}
            <p role="status" className="screen-latest">
              {events.at(-1)?.kind === 'start' && mission.status === 'running' && events.at(-1)?.text}
            </p>
          </section>
          {delegated.length > 0 && (
            <section>
              <h4>Delegated to</h4>
              {delegated.map((e, i) => {
                const target = recipient(e.to)
                return (
                  target && (
                    <button className="screen-delegate" type="button" key={i} onClick={() => inspect(target)}>
                      <Portrait agent={target} size={28} />
                      <span>
                        <strong>{target.name}</strong> · {target.role}
                        <small>{e.text}</small>
                      </span>
                      <Icon name="right" size={16} />
                    </button>
                  )
                )
              })}
            </section>
          )}
          {receipts.length > 0 && (
            <section>
              <h4>File activity</h4>
              {receipts
                .slice()
                .reverse()
                .map((receipt, i) => (
                  <div className="screen-receipt" key={i}>
                    <Icon name="code" size={15} />
                    <code>{receipt.path && pathFor(receipt.path)}</code>
                    <time>{clock.format(receipt.at)}</time>
                  </div>
                ))}
              {archived && <p className="screen-muted">Task {mission.status}. The staged diff is closed.</p>}
            </section>
          )}
          {work.length > 0 && (
            <section>
              <h4>Completed work</h4>
              {work.map((e, i) => (
                <details className="screen-output" key={i} open={!archived && i === work.length - 1}>
                  <summary>
                    {eventNames[e.kind]} · {clock.format(e.at)}
                  </summary>
                  <pre>{e.text}</pre>
                </details>
              ))}
            </section>
          )}
          {activity.length > 0 && (
            <section>
              <h4>Activity</h4>
              {activity.map((e, i) => (
                <div key={activity.length - i} className="screen-event">
                  <div className="screen-line">
                    <strong>
                      {eventNames[e.kind]}
                      {e.kind === 'chat' ? ' · ' + (recipient(e.by)?.name ?? 'Teammate') : ''}
                    </strong>
                    <time>{clock.format(e.at)}</time>
                  </div>
                  <p>{e.text}</p>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  )
}
