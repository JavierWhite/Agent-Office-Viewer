import { useState } from 'react'
import { atlas, leads, member, staffingCandidates } from '../data/crew'
import type { AtlasController } from '../hooks/useAtlas'
import type { Agent } from '../types/agent'
import type { VoteAction } from '../types/atlas'
import { Icon } from './Icon'
import { Portrait } from './Portrait'

interface Props {
  office: AtlasController
  agent?: Agent
  choose: (id: string) => void
}

export function StaffingReview({ office, agent, choose }: Props) {
  const [priority, edit] = useState('')
  const [draft, start] = useState(false)
  const [error, fail] = useState('')
  const vote = office.vote
  const running = vote?.status === 'running'
  const pending = vote?.status === 'pending'
  const roster = office.agents ?? []
  const workers = staffingCandidates(roster).length
  const task = office.missions[0]?.status
  const blocked = !office.connected ? 'Reconnecting to the local office server…'
    : office.chatAgent ? 'Finish the current chat first.'
      : task === 'running' ? 'Finish the current task first.'
        : task === 'review' ? 'Review the pending project changes first.' : ''
  const unavailable = blocked || (!office.ready ? office.problem || 'The local model is offline.' : '')
  async function send(action: VoteAction) {
    fail('')
    const problem = await office.submit({ vote: action })
    if (problem) fail(problem)
    else {
      start(false)
      edit('')
    }
  }

  if (!vote || (draft && !running && !pending)) {
    return (
      <form className="staff-scroll staff-new" onSubmit={(e) => {
        e.preventDefault()
        if (agent && priority.trim() && !unavailable && !office.sending && workers)
          void send({ action: 'start', by: agent.id, priority: priority.trim() })
      }}>
        <h3>What should the team prioritize?</h3>
        <p>Free up capacity by taking a specialist off future assignments. You can restore them later.</p>
        <label htmlFor="staff-proposer">Ask an agent to nominate a specialist</label>
        <select id="staff-proposer" value={agent?.id ?? ''} onChange={(e) => choose(e.target.value)}>
          {roster.map((person) => (
            <option key={person.id} value={person.id}>{person.name} · {person.role || person.department}</option>
          ))}
        </select>
        <label htmlFor="staff-priority">Resource priority</label>
        <textarea id="staff-priority" rows={3} required maxLength={300}
          placeholder="Keep release testing covered and reduce the number of parallel coding assignments."
          value={priority} onChange={(e) => edit(e.target.value)} />
        <ol>
          <li><strong>{agent?.name ?? 'Your agent'}</strong> considers {workers} eligible specialists. Each lead keeps at least one.</li>
          <li><strong>{leads.length} team leads</strong> vote and explain their choices.</li>
          <li><strong>Atlas</strong> reviews the votes. Only you can approve a recommended removal.</li>
        </ol>
        <p>Starting a vote pauses new tasks until the decision is settled.</p>
        {(unavailable || !workers) && <p role="status">{unavailable || 'No specialists are eligible for removal.'}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="chat-actions">
          {vote && <button type="button" className="control" onClick={() => start(false)}>Last vote</button>}
          <button type="submit" className="control chat-primary"
            disabled={!agent || !priority.trim() || !!unavailable || !workers || office.sending}>
            {office.sending ? 'Starting…' : 'Start staffing vote'}<Icon name="right" size={16} />
          </button>
        </div>
      </form>
    )
  }

  const person = member(vote.nominee)
  const proposer = member(vote.by)
  const name = person?.name ?? 'the specialist'
  const removed = !!vote.nominee && office.roster?.removed.includes(vote.nominee)
  const active = member(vote.active)
  const count = vote.ballots.length
  const remove = vote.ballots.filter((b) => b.choice === 'remove').length
  const heading = {
    running: !vote.nominee ? 'Reviewing priorities' : count === leads.length ? 'Atlas is reviewing' : 'Leads are voting',
    pending: 'Your decision is needed',
    approved: removed ? name + ' removed from the roster' : name + ' restored to the roster',
    rejected: 'You kept ' + name,
    retained: person ? 'Atlas kept ' + name : 'The team stays together',
    cancelled: 'Vote cancelled',
    failed: 'Vote interrupted',
  }[vote.status]

  return (
    <section className="staff-result" aria-label="Staffing recommendation">
      <div className="staff-scroll" key={vote.id}>
        <h3 role="status">{heading}</h3>
        <p><strong>Priority</strong> · {vote.priority}</p>
        {running && <p>{active ? active.name + ' is considering the priority…' : 'Waiting for the next decision…'}</p>}
        {person && (
          <div className="staff-person">
            <Portrait agent={person} size={44} />
            <div><strong>{person.name}</strong><small>{person.role} · {person.department}</small></div>
          </div>
        )}
        {vote.reason && <p><strong>{proposer?.name ?? 'Proposer'}</strong> · {vote.reason}</p>}
        {vote.decision && (
          <div className="staff-decision">
            <Portrait agent={atlas} size={36} />
            <div>
              <strong>Atlas recommends {vote.decision.choice === 'remove' ? 'removal' : 'keeping the team'}</strong>
              <p>{vote.decision.reason}</p>
            </div>
          </div>
        )}
        {!!vote.problem && <p role="alert">{vote.problem}</p>}
        {vote.nominee && (
          <>
            <div className="staff-count" aria-live="polite">
              <strong>Team leads · {count}/{leads.length}</strong>
              <span>{remove} remove · {count - remove} keep</span>
            </div>
            <ul>
              {vote.ballots.map((ballot) => {
                const by = member(ballot.by)
                return (
                  <li key={ballot.by}>
                    {by && <Portrait agent={by} size={32} />}
                    <div>
                      <strong>{by?.name ?? 'Lead'}</strong> <small>{by?.department}</small>
                      <p>{ballot.reason}</p>
                    </div>
                    <b className={'staff-' + ballot.choice}>{ballot.choice === 'remove' ? 'Remove' : 'Keep'}</b>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
      <div className="staff-footer">
        {pending && <p>Removal skips {name} on future assignments. You can restore them later.</p>}
        {blocked && <p role="status">{blocked}</p>}
        {error && <p role="alert">{error}</p>}
        <div className="chat-actions">
          {running ? (
            <button className="control" disabled={!office.connected || office.sending}
              onClick={() => send({ action: 'cancel', id: vote.id })}>Cancel vote</button>
          ) : pending ? (
            <>
              <button className="control" disabled={!!blocked || office.sending}
                onClick={() => send({ action: 'reject', id: vote.id })}>Keep {name}</button>
              <button className="control chat-primary"
                disabled={!!blocked || office.sending || !person || vote.decision?.choice !== 'remove'}
                onClick={() => send({ action: 'approve', id: vote.id })}>Approve removal</button>
            </>
          ) : (
            <>
              {vote.status === 'approved' && removed && person && (
                <button className="control" disabled={!!blocked || office.sending}
                  onClick={async () => fail((await office.submit({ roster: { action: 'restore', id: person.id } })) ?? '')}>
                  <Icon name="recover" />Restore {name}
                </button>
              )}
              <button className="control" onClick={() => { fail(''); start(true) }}>New vote</button>
            </>
          )}
        </div>
      </div>
    </section>
  )
}
