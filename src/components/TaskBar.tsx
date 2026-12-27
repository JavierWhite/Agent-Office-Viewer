import { useCallback, useLayoutEffect, useRef, useState, useImperativeHandle, type RefObject } from 'react'
import type { Agent } from '../types/agent'
import { atlas, crew, leads, member } from '../data/crew'
import { WorkflowDialog } from './WorkflowDialog'
import type { WorkflowApproval } from '../types/projectWorkflow'
import { ProjectPicker } from './ProjectPicker'
import { ReviewDialog } from './ReviewDialog'
import { LocalRunStatus } from './LocalRunStatus'
import { localModel, type Mission } from '../types/atlas'
import { taskProject, type ProjectAttachment } from '../hooks/projectSetup'
import { openAgentChat, type AtlasController } from '../hooks/useAtlas'
import { Portrait } from './Portrait'
import { Icon } from './Icon'

interface Props {
  session?: import('../types/sessionOptions').OfficeSession | null
  handoff?: ProjectAttachment
  consumeHandoff: () => void
  swarm: RefObject<((m: Mission) => void) | null>
  office: AtlasController
  live: boolean
  sessions: number
  workers: Agent[]
  open: boolean
  toggle: (open: boolean) => void
  begin: () => void
}
export function TaskBar({ session, office, live, sessions, workers, open, toggle, begin, swarm, handoff, consumeHandoff }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const preference = office.roster?.profiles?.[atlas.id]?.deployment ?? 'auto'
  // A shared profile cannot authorize hosted inference for another browser
  // or change the destination of a draft that is already open.
  const [hostedDraft, setHostedDraft] = useState<boolean>()
  const defaultHosted = preference !== 'local' && localStorage.getItem('office.atlas') === 'gpt'
  const gptAtlas = hostedDraft ?? defaultHosted
  const openTask = useCallback(() => {
    setHostedDraft(defaultHosted)
    modal.current?.showModal()
  }, [defaultHosted])
  const [confirm, setConfirm] = useState(false)
  const [efficientDraft, setEfficientDraft] = useState<boolean>()
  const efficientLeads = efficientDraft ?? session?.efficientLeads ?? true
  const [project, setProject] = useState<ProjectAttachment>()
  useLayoutEffect(() => {
    if (!handoff) return
    setProject(handoff)
    openTask()
    consumeHandoff()
  }, [handoff, consumeHandoff, openTask])
  const [selecting, setSelecting] = useState(false)
  const [pickerId, setPickerId] = useState(0)
  const [review, setReview] = useState<string>()
  const [task, setTask] = useState('')
  const [choice, choose] = useState<string[]>([])
  const [full, setFull] = useState(false)
  const [error, fail] = useState('')
  const [rounds, setRounds] = useState(() => localStorage.getItem('office.rounds') !== 'off')
  const [swarming, setSwarming] = useState(false)
  const [followUp, setFollowUp] = useState('')
  const voting = live && office.vote?.status === 'running'
  const pending = live && office.vote?.status === 'pending'
  const chatting = live && !!office.chatAgent
  const occupied = voting || pending || chatting
  useImperativeHandle(
    swarm,
    () => (m) => {
      const outline = m.events
        .filter((e) => e.kind === 'assign' && e.by === atlas.id)
        .map((e) => e.text)
        .join('\n')
      const last = m.events
        .findLast((e) => e.kind === 'result' || e.kind === 'issue')
        ?.text.split('\n\nRecorded contributions\n')[0]
      setTask(
        (
          'Continue and improve the selected task “' +
          m.title +
          '”. Review the prior work and address remaining issues.\n\n' +
          outline +
          (last ? '\n\nPrior report\n' + last : '')
        ).slice(0, 6000),
      )
      setProject(undefined)
      setSwarming(true)
      setFollowUp(m.title)
      choose(leads.map((a) => a.id))
      setFull(false)
      fail('')
      openTask()
    },
    [openTask],
  )
  const current = live ? office.missions[0] : undefined
  const busy = current?.status === 'running'
  const waiting = current?.status === 'review'
  const active = office.agents?.find(a => a.id === current?.active) ?? member(current?.active)
  const name = current?.parallel?.length
    ? current.parallel.map((id) => member(id)?.name).join(' + ')
    : active
      ? active.name + ' · ' + active.harness
      : 'Atlas'
  async function sendTask(workflow?: WorkflowApproval, team = choice) {
    const result = await office.submit({
      task,
      leads: team,
      workflow,
      efficientLeads,
      full,
      project: project && taskProject(project),
      swarm: swarming,
      gptAtlas,
      rounds,
    })
    setConfirm(false)
    if (result) {
      fail(result)
      return
    }
    setTask('')
    setSwarming(false)
    setFollowUp('')
    setProject(undefined)
    choose([])
    setFull(false)
    modal.current?.close()
    begin()
  }
  return (
    <div className="task-bar">
      <button
        className="give-task"
        onClick={() => {
          if (waiting) {
            setReview(current.id)
            return
          }
          if (busy) {
            toggle(true)
            return
          }
          if (occupied) {
            openAgentChat(office.chatAgent ?? office.vote?.by, !chatting)
            return
          }
          fail('')
          openTask()
        }}
      >
        <Portrait agent={atlas} size={28} />
        {waiting ? 'Review changes'
          : busy ? 'Watch ' + (active?.name ?? 'Atlas')
            : chatting ? 'View chat'
              : pending ? 'Review staffing'
                : voting ? 'Watch vote' : 'Give Atlas a task'}
        <Icon name={waiting ? 'code' : busy || voting ? 'live' : occupied ? 'right' : 'plus'} />
      </button>
      <div className="task-summary">
        {waiting ? (
          <>
            <strong>
              {current.project?.count} pending · {current.project?.name}
            </strong>
            <span>{current.project?.result?.message ?? 'Awaiting your approval'}</span>
          </>
        ) : busy ? (
          <>
            <strong>{office.connected ? name : 'Last known task'}</strong>
            <LocalRunStatus office={office} mission={current} compact />
          </>
        ) : chatting ? (
          <>
            <strong>Direct chat</strong>
            <span>{member(office.chatAgent)?.name} is replying…</span>
          </>
        ) : pending ? (
          <>
            <strong>Staffing decision needed</strong>
            <span>Atlas recommends removing {member(office.vote?.nominee)?.name}. You decide.</span>
          </>
        ) : voting ? (
          <>
            <strong>Staffing vote in progress</strong>
            <span>{member(office.vote?.active)?.name ?? 'Team'} · {office.vote?.ballots.length} of {leads.length} votes</span>
          </>
        ) : live && workers.length ? (
          <>
            <strong><i className="signal online" />{workers.length} working · {[...new Set(workers.map(a => a.harness))].join(', ')}</strong>
            <span>{[...new Set(workers.map(a => a.department))].map(team =>
              team + ' ×' + workers.filter(a => a.department === team).length).join(' · ')}</span>
          </>
        ) : live ? (
          <>
            <strong>
              <i className={'signal ' + (office.ready && office.connected ? 'online' : '')} />
              {!office.connected
                ? 'Connecting…'
                : office.ready
                  ? gptAtlas
                    ? 'GPT‑6 Atlas · local team'
                    : 'Local · ' + (preference === 'local' ? atlas.model : localModel)
                  : 'Ollama offline'}
            </strong>
            <span>
              {office.problem ||
                sessions + ' external session' + (sessions === 1 ? '' : 's') + ' · ' + (office.agents?.length ?? crew.length) + ' office seats'}
            </span>
          </>
        ) : (
          <span>Demo office · Sending a task switches to Live mode</span>
        )}
      </div>
      {live && (
        <button
          className="control task-feed open-chat"
          aria-haspopup="dialog"
          aria-label="Agent chat"
          title="Chat with an agent or review staffing"
          onClick={() => openAgentChat(office.chatAgent)}
        >
          <Icon name="chat" />
          <span className="chat-wide">Agent chat</span>
          <span className="chat-short">Chat</span>
        </button>
      )}
      {live && (
        <button className="control task-feed" aria-pressed={open} onClick={() => toggle(!open)}>
          <Icon name={open ? 'group' : 'terminal'} />
          {open ? 'Roster' : 'Task feed'}
          {busy && !open && <i className="signal online" />}
        </button>
      )}
      {waiting && review === current.id && (
        <ReviewDialog mission={current} close={() => setReview(undefined)} />
      )}
      <dialog className="panel task-modal" ref={modal} aria-label="Give Atlas a task"
        onClose={() => {
          // Reopening a draft requires fresh inspection and fresh test consent.
          setHostedDraft(undefined)
          setEfficientDraft(undefined)
          setConfirm(false)
          setProject(undefined)
          setPickerId((id) => id + 1)
        }}>
        <div className="panel-head">
          <h2>
            <Portrait agent={atlas} />
            {swarming ? 'Swarm task' : 'Give Atlas a task'}
          </h2>
          <button className="icon-btn" aria-label="Close task" onClick={() => modal.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (selecting || office.sending || busy || waiting || occupied) return
            fail('')
            if (project) setConfirm(true)
            else void sendTask()
          }}
        >
          {followUp && (
            <p>Follow-up to “{followUp}” using saved reports. Attach a folder again for project edits.</p>
          )}
          <label className="task-label" htmlFor="brief">
            What should the team deliver?
          </label>
          <textarea
            id="brief"
            autoFocus
            value={task}
            onChange={(e) => setTask(e.target.value)}
            rows={3}
            required
            maxLength={6000}
            placeholder="Build a TypeScript inventory filter and write tests for empty searches…"
          />
          <ProjectPicker key={pickerId + ':' + followUp} value={project} onChange={setProject} onBusy={setSelecting} />
          <div className="lead-title">
            <strong>Team leads</strong>
            <button
              type="button"
              onClick={() => {
                choose([])
                setFull(false)
                setSwarming(false)
              }}
            >
              {choice.length ? 'Use automatic selection' : 'Atlas chooses'}
            </button>
          </div>
          <div className="lead-grid">
            {leads.map((lead) => (
              <button
                key={lead.id}
                type="button"
                aria-pressed={choice.includes(lead.id)}
                onClick={() => {
                  setFull(false)
                  setSwarming(false)
                  choose((prev) =>
                    prev.includes(lead.id) ? prev.filter((id) => id !== lead.id) : [...prev, lead.id],
                  )
                }}
              >
                <Portrait agent={lead} size={32} />
                <span>
                  <strong>{lead.name}</strong>
                  <small>{lead.department}</small>
                </span>
              </button>
            ))}
          </div>
          <div className="swarm-options">
            <label className="full-team">
              <input
                type="checkbox"
                checked={full}
                onChange={(e) => {
                  setSwarming(false)
                  setFull(e.target.checked)
                  choose(e.target.checked ? leads.map((a) => a.id) : [])
                }}
              />
              <span>Full team · {crew.length} agents</span>
            </label>
            <button
              type="button"
              className="control swarm-switch"
              aria-pressed={swarming}
              onClick={() => {
                setFull(false)
                setSwarming(!swarming)
                choose(swarming ? [] : leads.map((a) => a.id))
              }}
            >
              <Icon name="swarm" />
              Swarm
            </button>
          </div>
          {swarming && (
            <p>
              All six leads and {crew.length - 7} specialists focus on this task. Text work runs in pairs. File edits take
              turns in the same working copy.
            </p>
          )}
          {full && (
            <p>
              All six leads assign their specialists, including coffee discussions. Swarm skips routine
              chats to focus on delivery.
            </p>
          )}
          <label className="full-team">
            <input type="checkbox" checked={efficientLeads} disabled={gptAtlas}
              onChange={e => setEfficientDraft(e.target.checked)} />
            {gptAtlas ? 'Hosted Atlas chooses models' : 'Prefer smaller local models for routine lead decisions'}
          </label>
          <label className="full-team">
            <input type="checkbox" checked={rounds} onChange={e => {
              setRounds(e.target.checked)
              localStorage.setItem('office.rounds', e.target.checked ? 'on' : 'off')
            }} />
            Management rounds · a local coordinator helps each lead choose work and team size
          </label>
          <label className="full-team">
            <input
              type="checkbox"
              checked={gptAtlas}
              onChange={(e) => {
                setHostedDraft(e.target.checked)
                localStorage.setItem('office.atlas', e.target.checked ? 'gpt' : 'local')
              }}
            />
            <span>GPT‑6 Atlas · choose local models by task</span>
          </label>
          <p>
            {gptAtlas
              ? 'Codex sends your brief, role and skill labels, and eligible model names to GPT‑6 Astra. ' +
                (project
                  ? 'Source files and worker submissions stay local. Atlas receives counts and test status.'
                  : 'Atlas also receives text submissions for the final answer.')
              : 'All roles run locally. Fixed models override the default ' + localModel + '.'}
          </p>
          <p>
            {project
              ? 'Atlas edits a temporary copy. Review and approve the diff before any changes reach your project.'
              : 'Attach a project for file edits or leave it blank for a text reply.'}{' '}
            Keep secrets out. {session?.history ? 'Reports are saved locally.' : 'Check session options for report retention.'}
          </p>
          {occupied && <p role="alert">Finish the current chat or staffing decision before starting a task.</p>}
          {(busy || waiting) && <p role="alert">Finish the current task or review its changes first.</p>}
          {(error || (live && office.problem)) && <p role="alert">{error || office.problem}</p>}
          <button
            className="control give-task"
            type="submit"
            disabled={!task.trim() || office.sending || selecting || occupied || busy || waiting}
          >
            {office.sending ? 'Starting…' : project ? 'Review workflow' : swarming ? 'Start swarm' : 'Send to Atlas'}
            <Icon name="right" />
          </button>
        </form>
      </dialog>
      {confirm && project && (
        <WorkflowDialog project={project} selected={choice} full={full} swarm={swarming}
          hosted={gptAtlas} rounds={rounds} efficient={efficientLeads} busy={office.sending}
          cancel={() => setConfirm(false)} start={(approval, team) => void sendTask(approval, team)} />
      )}
    </div>
  )
}
