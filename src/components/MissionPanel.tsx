import { useState, useRef, useEffect } from 'react'
import { atlas, crew, member } from '../data/crew'
import type { Mission, Update } from '../types/atlas'
import type { AtlasController } from '../hooks/useAtlas'
import { ReviewDialog } from './ReviewDialog'
import { LocalRunStatus } from './LocalRunStatus'
import { Portrait } from './Portrait'
import { Icon } from './Icon'

function excerpt(text: string) {
  const plain = text
    .replace(/^[#>]+\s*/gm, '')
    .replace(/\*\*|\x60\x60\x60\w*/g, '')
    .trim()
  return plain.length > 135 ? plain.slice(0, 135) + '…' : plain
}
function download(m: Mission) {
  const lines = m.events
    .filter((e) => e.kind !== 'start')
    .map((e) => {
      const author = member(e.by)
      const route = m.allocations?.[e.by]
      const stamp = new Date(e.at).toISOString().slice(11, 19) + ' UTC'
      const heading = '## ' + author?.name + (e.to ? ' → ' + member(e.to)?.name : '')
      const details = [stamp, author?.harness, route?.model, route?.effort].filter(Boolean).join(' · ')
      return heading + '\n\n' + details + '\n\n' + e.text
    })
  const url = URL.createObjectURL(
    new Blob([['# ' + m.title, ...lines].join('\n\n')], { type: 'text/markdown' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'atlas-' + m.id.slice(0, 8) + '.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function MissionPanel({
  office,
  close,
  followUp,
}: {
  office: AtlasController
  close: () => void
  followUp: (m: Mission) => void
}) {
  const [id, pick] = useState('')
  const [chat, setChat] = useState(false)
  const [replay, setReplay] = useState(0)
  const [error, fail] = useState('')
  const [review, setReview] = useState(false)
  const [reading, read] = useState<Update>()
  const dialog = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const [clock, tick] = useState(Date.now())
  const m = office.missions.find((t) => t.id === id) ?? office.missions[0]
  const locked =
    office.missions[0]?.status === 'review' ||
    office.missions[0]?.status === 'running' ||
    !!office.chatAgent ||
    office.vote?.status === 'pending' ||
    office.vote?.status === 'running'
  const running = m?.status === 'running'
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  useEffect(() => {
    const box = log.current
    if (box) box.scrollTop = box.scrollHeight
  }, [m?.id, m?.events.length, chat, replay])
  const total = m?.events.length ?? 0
  useEffect(() => {
    if (!replay || running) return
    const timer = setTimeout(() => setReplay(replay >= total ? 0 : replay + 1), 1000)
    return () => clearTimeout(timer)
  }, [replay, total, running])
  const events = replay
    ? (m?.events.slice(0, replay) ?? [])
    : (m?.events.filter((e) => !chat || e.kind === 'chat') ?? [])
  const seconds = m ? Math.max(0, Math.floor(((m.ended ?? clock) - m.started) / 1000)) : 0
  const source = member(reading?.by) ?? atlas
  return (
    <aside className="panel mission">
      <div className="panel-head">
        <h2>Task feed</h2>
        <button className="icon-btn" aria-label="Close task feed" onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      {m && (
        <div className="mission-info">
          <select
            aria-label="Task history"
            value={m.id}
            onChange={(e) => {
              setReplay(0)
              pick(e.target.value)
              fail('')
            }}
          >
            {office.missions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <div>
            <strong className={'phase ' + m.status}>{office.connected ? m.status : 'Reconnecting'}</strong>
            <span>
              {Math.floor(seconds / 60)}m {seconds % 60}s
            </span>
            {running ? (
              <button
                onClick={async () => fail((await office.submit({ cancel: m.id })) ?? '')}
                disabled={office.sending}
              >
                Cancel task
              </button>
            ) : (
              <button onClick={() => download(m)}>Download</button>
            )}
          </div>
          <LocalRunStatus key={m.id} office={office} mission={m} onRetried={() => {
            pick('')
            setChat(false)
            setReplay(0)
          }} />
          {running && m.swarm === 'available' ? (
            <button
              className="control swarm-run"
              disabled={office.sending || !office.connected}
              onClick={async () => fail((await office.submit({ swarmTask: m.id })) ?? '')}
              title="Bring all agents into this task without starting over"
            >
              <Icon name="swarm" size={16} /> Swarm this task
            </button>
          ) : running && m.swarm ? (
            <div className="swarm-status" role="status">
              <Icon name="swarm" size={16} />
              {m.swarm === 'requested'
                ? 'Recruiting the full office…'
                : 'Swarm · ' +
                  m.events.filter((e) => e.kind === 'work' || e.kind === 'issue').length +
                  ' / ' + (crew.length - 7) + ' specialists finished'}
            </div>
          ) : !running && m.status !== 'review' ? (
            <button
              className="control swarm-run"
              disabled={locked || office.sending || !office.connected}
              onClick={() => followUp(m)}
              title={
                locked
                  ? 'Finish the current task, review, chat or staffing decision first'
                  : 'Start a new swarm from this task’s saved report'
              }
            >
              <Icon name="swarm" size={16} /> Swarm follow-up
            </button>
          ) : null}
          {m.project && (
            <>
              <div className="project-progress">
                <Icon name="code" size={16} />
                <strong>{m.project.name}</strong>
                <span>
                  {m.project.count} {m.project.count === 1 ? 'file' : 'files'}
                </span>
              </div>
              {m.project.result && (
                <p className={'test-status ' + m.project.result.status}>{m.project.result.message}</p>
              )}
              {(m.status === 'review' || (running && m.project.count > 0)) && (
                <button className="control view-edits" onClick={() => setReview(true)}>
                  {running ? 'View live changes' : 'Review changes'} <Icon name="right" size={15} />
                </button>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      {review && m && (m.status === 'review' || running) && (
        <ReviewDialog mission={m} close={() => setReview(false)} />
      )}
      <div className="mission-tabs">
        <button
          aria-pressed={!chat && !replay}
          onClick={() => {
            setReplay(0)
            setChat(false)
          }}
        >
          All activity
        </button>
        <button
          aria-pressed={chat}
          onClick={() => {
            setReplay(0)
            setChat(true)
          }}
        >
          Break room {m?.events.filter((e) => e.kind === 'chat').length || ''}
        </button>
        {m && !running && total > 1 && (
          <button
            aria-pressed={!!replay}
            onClick={() => {
              setChat(false)
              setReplay(replay ? 0 : 1)
            }}
            title="Replay recorded events without starting a new task"
          >
            {replay ? 'Stop ' + replay + '/' + total : 'Replay'}
          </button>
        )}
      </div>
      <div className="mission-log" ref={log} role="log">
        {!events.length && (
          <div className="mission-empty">
            <Portrait agent={atlas} size={54} />
            <strong>{chat ? 'Coffee break' : 'Atlas is ready'}</strong>
            <p>
              {chat
                ? 'Agents share a sticking point and a practical fix here during tasks.'
                : 'Give Atlas a task to see assignments, conversations and results here.'}
            </p>
          </div>
        )}
        {events.map((event, i) => {
          const by = member(event.by) ?? atlas
          const to = member(event.to)
          const route = m?.allocations?.[event.to && event.kind === 'assign' ? event.to : event.by]
          const detailed = event.kind === 'work' || event.kind === 'result' || event.kind === 'issue'
          return (
            <article className={'entry ' + event.kind} key={m?.id + '-' + i}>
              <Portrait agent={by} size={30} />
              <div>
                <div className="entry-name">
                  <strong>
                    {by.name}
                    {to ? ' → ' + to.name : ''}
                  </strong>
                  <time>
                    {new Date(event.at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                      hour12: false,
                    })}
                  </time>
                </div>
                <small>
                  {event.kind === 'assign' && route ? 'Assigned · ' + to?.harness : by.harness}
                  {route ? ' · ' + route.model + ' · ' + route.effort : ''}
                  {event.kind === 'handoff' ? ' · Management handoff' : event.kind === 'chat'
                    ? ' · Break room'
                    : event.kind === 'test'
                      ? ' · Tests'
                      : event.kind === 'file'
                        ? ' · Files'
                        : ''}
                </small>
                <p>{detailed ? excerpt(event.text) : event.text}</p>
                {detailed && (
                  <button
                    onClick={() => {
                      read(event)
                      dialog.current?.showModal()
                    }}
                  >
                    {event.kind === 'result'
                      ? 'Read final answer'
                      : event.kind === 'issue'
                        ? 'View issue'
                        : 'View submission'}
                    <span aria-hidden="true"> →</span>
                  </button>
                )}
              </div>
            </article>
          )
        })}
      </div>
      <dialog className="panel task-modal result-modal" ref={dialog} aria-label="Task output">
        <div className="panel-head">
          <h2>
            <Portrait agent={source} />
            {source.name} · {source.harness}
          </h2>
          <button className="icon-btn" aria-label="Close output" onClick={() => dialog.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        <pre>{reading?.text}</pre>
        <div className="result-foot">
          <button className="control" onClick={() => m && download(m)}>
            Download full report
          </button>
        </div>
      </dialog>
    </aside>
  )
}
