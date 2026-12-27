import { useEffect, useRef, useState } from 'react'
import { atlas, member } from '../data/crew'
import { chatEvent, requestChat, type AtlasController, type ChatTarget } from '../hooks/useAtlas'
import { localModel } from '../types/atlas'
import { Icon } from './Icon'
import { Portrait } from './Portrait'
import { StaffingReview } from './StaffingReview'
import './vote.css'

interface Thread {
  draft: string
  turns: { message: string; reply: string }[]
}

export function AgentChat({ office }: { office: AtlasController }) {
  const modal = useRef<HTMLDialogElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const request = useRef<AbortController | null>(null)
  const [selected, pick] = useState(atlas.id)
  const [filter, search] = useState('')
  const [staffing, review] = useState(false)
  const [open, show] = useState(false)
  const [threads, update] = useState<Record<string, Thread>>({})
  const [busy, setBusy] = useState<'send' | 'clear'>()
  const [clearing, confirm] = useState(false)
  const [error, fail] = useState('')
  const team = office.agents ?? []
  const agent = team.find((a) => a.id === selected) ?? team[0]
  const id = agent?.id ?? ''
  const thread = threads[id] ?? { draft: '', turns: [] }
  const query = filter.trim().toLowerCase()
  const matches = team.filter((a) => [a.name, a.role, a.department].some((s) => s?.toLowerCase().includes(query)))
  const voting = office.vote?.status === 'running'
  const action = office.vote?.status === 'pending'
  const blocked = !office.connected ? 'Waiting for the local office server…'
    : office.missions[0]?.status === 'running' ? 'Chat resumes when the current task ends.'
      : voting ? 'Wait for the staffing vote to finish or cancel it in Staffing vote.'
        : office.chatAgent ? (member(office.chatAgent)?.name ?? 'An agent') + ' is replying in another chat.'
          : !office.ready ? office.problem || 'The local model is offline.' : ''

  useEffect(() => {
    function launch(event: Event) {
      const target = (event as CustomEvent<ChatTarget>).detail
      if (target.agent) pick(target.agent)
      search('')
      fail('')
      confirm(false)
      review(target.staffing)
      show(true)
      modal.current?.showModal()
    }
    window.addEventListener(chatEvent, launch)
    return () => {
      window.removeEventListener(chatEvent, launch)
      request.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (!open || staffing) return
    input.current?.focus()
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [open, staffing, id, thread.turns.length, busy])

  useEffect(() => {
    const removed = office.roster?.removed
    if (!removed?.length) return
    update((current) => {
      if (!removed.some((key) => current[key])) return current
      return Object.fromEntries(Object.entries(current).filter(([key]) => !removed.includes(key)))
    })
  }, [office.roster])

  function choose(next: string) {
    pick(next)
    confirm(false)
    fail('')
  }

  function save(next: Thread) {
    update((prev) => ({ ...prev, [id]: next }))
  }

  async function submit(clear: boolean) {
    const message = thread.draft.trim()
    if (request.current || !id || !office.connected || office.sending || (!clear && (blocked || !message))) return
    fail('')
    const controller = new AbortController()
    request.current = controller
    setBusy(clear ? 'clear' : 'send')
    try {
      const reply = await requestChat(id, clear ? { clear: true } : { message }, controller.signal)
      if (!controller.signal.aborted) {
        const turns = clear ? [] : [...thread.turns, { message, reply }].slice(-6)
        save({ draft: '', turns })
      }
    } catch (err) {
      if (controller.signal.aborted) fail('Reply stopped. Your draft is ready to resend.')
      else if (err instanceof Error && err.name === 'TimeoutError') fail('Chat timed out. Try again.')
      else if (err instanceof TypeError || err instanceof SyntaxError || !(err instanceof Error))
        fail('Could not reach the local office server. Try again.')
      else fail(err.message)
    } finally {
      request.current = null
      setBusy(undefined)
      confirm(false)
    }
  }

  return (
    <dialog
      className="panel agent-chat"
      aria-labelledby="chat-title"
      ref={modal}
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() }}
      onClose={() => {
        show(false)
        if (busy === 'send') request.current?.abort()
      }}
    >
      <div className="panel-head">
        <h2 id="chat-title"><Icon name="chat" size={23} />Agent chat</h2>
        <button className="icon-btn" aria-label="Close agent chat" onClick={() => modal.current?.close()}>
          <Icon name="close" />
        </button>
      </div>
      <div className="chat-modes" role="group" aria-label="Chat view">
        <button aria-pressed={!staffing} onClick={() => review(false)}>Direct messages</button>
        <button aria-pressed={staffing} disabled={!!busy} onClick={() => review(true)}>
          Staffing vote
          {(action || voting) && <b>{action ? 'Review' : 'Live'}</b>}
        </button>
      </div>
      {!open ? null : staffing ? (
        <StaffingReview office={office} agent={agent} choose={choose} />
      ) : !agent ? (
        <p className="chat-note" role="status">{office.connected ? 'No office agents available.' : blocked}</p>
      ) : (
        <div className="chat-layout">
          <aside className="chat-directory" aria-label="Choose a recipient">
            <label className="chat-search">
              <Icon name="search" size={16} />
              <input type="search" placeholder="Find an agent" aria-label="Find an agent"
                value={filter} onChange={(e) => search(e.target.value)} />
            </label>
            <div className="chat-people">
              {matches.map((person) => (
                <button key={person.id} aria-pressed={id === person.id} disabled={!!busy}
                  onClick={() => choose(person.id)}>
                  <Portrait agent={person} size={34} />
                  <span><strong>{person.name}</strong><small>{person.role || person.department}</small></span>
                </button>
              ))}
              {!matches.length && <p role="status">No matching agents.</p>}
            </div>
          </aside>
          <section className="chat-thread" aria-label={'Chat with ' + agent.name}>
            <div className="chat-contact">
              <Portrait agent={agent} size={38} />
              <div>
                <strong>{agent.name}</strong>
                <small>{agent.role} · {agent.department}</small>
                <select aria-label="Chat with" value={id} disabled={!!busy} onChange={(e) => choose(e.target.value)}>
                  {team.map((person) => <option key={person.id} value={person.id}>
                    {person.name} · {person.role || person.department}
                  </option>)}
                </select>
              </div>
              <button className="chat-clear" disabled={!!busy || !!office.chatAgent || !office.connected}
                onClick={() => confirm(true)}>Clear chat</button>
            </div>
            <div className="chat-log" ref={log} role="log" aria-label={'Messages with ' + agent.name} tabIndex={0}>
              {!thread.turns.length && busy !== 'send' && (
                <div className="chat-welcome">
                  <Portrait agent={agent} size={64} />
                  <h3>Chat with {agent.name}</h3>
                  <p>{agent.skills.join(' · ') || agent.role}</p>
                  <small>Read-only chat uses {localModel} locally. The server remembers the last six exchanges until cleared or restarted.</small>
                </div>
              )}
              {thread.turns.map(({ message, reply }, i) => (
                <article key={i}>
                  <p className="chat-out"><strong>You</strong>{message}</p>
                  <p className="chat-in"><strong>{agent.name}</strong>{reply}</p>
                </article>
              ))}
              {busy === 'send' && (
                <article>
                  <p className="chat-out"><strong>You</strong>{thread.draft.trim()}</p>
                  <p className="chat-in">{agent.name} is replying…</p>
                </article>
              )}
            </div>
            {clearing ? (
              <div className="chat-compose" role="group" aria-label="Confirm clearing chat">
                <p>Clear the messages and saved context for {agent.name} on this local server?</p>
                <div className="chat-actions">
                  <button className="control" disabled={!!busy} onClick={() => confirm(false)}>Cancel</button>
                  <button className="control" disabled={!!busy} onClick={() => submit(true)}>
                    {busy ? 'Clearing…' : 'Clear messages'}
                  </button>
                </div>
              </div>
            ) : (
              <form className="chat-compose" onSubmit={(e) => { e.preventDefault(); void submit(false) }}>
                {error && <p role="alert">{error}</p>}
                {!busy && blocked && <p role="status">{blocked}</p>}
                <textarea ref={input} rows={2} maxLength={4000} required readOnly={!!busy}
                  placeholder={'Message ' + agent.name + '…'} aria-label={'Message ' + agent.name}
                  value={thread.draft}
                  onChange={(e) => save({ ...thread, draft: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      e.currentTarget.form?.requestSubmit()
                    }
                  }}
                />
                <div className="chat-actions">
                  <small>Enter to send · Shift + Enter for a new line</small>
                  {busy ? (
                    <button type="button" className="control" onClick={() => request.current?.abort()}>Stop</button>
                  ) : (
                    <button type="submit" className="control chat-primary"
                      disabled={!!blocked || !thread.draft.trim() || office.sending}>
                      Send <Icon name="right" size={16} />
                    </button>
                  )}
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </dialog>
  )
}
