import type { Agent } from '../types/agent'
import type { Capacity } from '../engine/layout'
import { BuildingCapacity } from './BuildingCapacity'
import { useEffect, useRef, useState } from 'react'
import { TabEditor } from './TabEditor'
import type { useDashboardTabs } from '../hooks/useDashboardTabs'
import { Link, useLocation } from 'react-router-dom'
import { crew, leads, member, nextSpecialist, reserved, type Member } from '../data/crew'
import type { AtlasController } from '../hooks/useAtlas'
import { tools, type RosterChange } from '../types/atlas'
import { Portrait } from './Portrait'
import { Icon } from './Icon'
import type { SetupState } from '../hooks/useSetup'
import { ZonePicker } from './ZonePicker'
import { Integrations } from './Integrations'
import { AgentManager } from './AgentManager'
import { AgentTools } from './AgentTools'
import { IdleCleanup } from './IdleCleanup'
import { TerminalOptions } from './TerminalOptions'
import type { useAgents } from '../hooks/useAgents'
import type { OfficeSession } from '../types/sessionOptions'

const sections = [
  ['session', 'Session & privacy', 'shield'],
  ['tabs', 'Dashboard tabs', 'move'],
  ['live-team', 'Team & agents', 'group'],
  ['integrations', 'Integrations', 'chip'],
  ['building', 'Building', 'office'],
  ['cleanup', 'Idle cleanup', 'time'],
  ['terminal', 'Terminal', 'terminal'],
] as const

interface Props {
  setup?: SetupState
  navigation: ReturnType<typeof useDashboardTabs>
  session: OfficeSession | null
  configureSession: () => void
  connection: ReturnType<typeof useAgents>['connection']
  agents: Agent[]
  capacity: Capacity
  setCapacity: (value: Capacity) => void
  office: AtlasController
  live: boolean
  zone: string
  setZone: (zone: string) => void
}

export function Settings({ setup, navigation, office, live, zone, setZone, agents, capacity, setCapacity, connection, session, configureSession }: Props) {
  const { state, hash } = useLocation()
  const current = sections.find(([id]) => hash === '#' + id)?.[0] ?? (state?.plugin ? 'integrations' : 'session')
  const [resident, select] = useState<string>(() => typeof state?.resident === 'string' ? state.resident : 'office:atlas')
  const selected = crew.find(a => a.id === resident) ?? crew[0]
  const [message, report] = useState('')
  const [removing, remove] = useState<Member>()
  const dialog = useRef<HTMLDialogElement>(null)
  const mission = office.missions.find(m => m.status === 'running')
  const held = reserved(mission)
  const assignments = new Set(mission?.events.filter(event => event.kind === 'assign').map(event => event.to))
  const pause = !live ? 'Switch to Live to manage the team. Demo always uses the sample roster.'
    : !office.connected ? 'Connecting to the office…'
    : office.chatAgent ? 'Wait for the chat reply before changing teams.'
    : office.vote?.status === 'running' || office.vote?.status === 'pending' ? 'Finish the staffing vote before changing teams.'
    : office.missions.some(m => m.status === 'review') ? 'Finish the pending review before changing teams.'
    : ''
  const locked = !!pause || office.sending
  const roster = office.roster ?? { additions: [], removed: [] }
  const canRemove = removing && !held.has(removing.id) && crew.some(a => a.id === removing.id)
    && crew.some(a => a.parentAgentId === removing.parentAgentId && a.id !== removing.id)

  useEffect(() => {
    if (removing) dialog.current?.showModal()
  }, [removing])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [current])

  function reviewRemoval(agent: Member) {
    report('')
    remove(agent)
  }

  async function change(action: RosterChange) {
    if (locked || (action.action === 'remove' && (!canRemove || removing?.id !== action.id))) return false
    const name = action.action === 'add' ? action.name.trim() : member(action.id)?.name
    const error = await office.submit({ roster: action })
    report(error || (action.action === 'add' ? name + ' joined the office.'
      : action.action === 'remove' ? name + ' moved to reserve.' : name + ' returned from reserve.'))
    if (!error) dialog.current?.close()
    return !error
  }
  return (
    <div className="settings-grid">
      <aside className="panel settings-menu" aria-label="Settings sections">
        <div className="panel-head"><h2>Settings</h2><Icon name="gear" /></div>
        <div>
          {sections.map(([id, label, icon]) => <Link key={id} to={'/settings#' + id} aria-current={current === id ? 'page' : undefined}>
            <Icon name={icon} size={17} /><span>{label}</span>
            {id === 'live-team' && live && office.connected && <small>{crew.length}</small>}
          </Link>)}
        </div>
      </aside>
      <div className="settings-content">
        <section hidden={current !== 'session'} className="panel">
          <div className="panel-head"><h2>Session &amp; privacy</h2><Icon name="shield" /></div>
          <div className="setting-input"><ZonePicker zone={zone} setZone={setZone} /></div>
          {setup && <div className="session-summary">
            <div className="settings-row">
              <h3>Startup &amp; updates</h3>
              <button type="button" className="control" id="setup-open" onClick={setup.open}>Open setup</button>
            </div>
            <p role="status">{setup.saved
              ? 'Remembered launch mode · ' + (setup.saved === 'live' ? 'Live' : 'Demo')
              : 'Ask which mode to open at launch.'}</p>
            {setup.saved && <button type="button" className="control" id="setup-forget" onClick={setup.forget}>
              Forget remembered mode
            </button>}
            <div className="setup-prefs">
              <label><input type="checkbox" checked={setup.updates}
                onChange={event => setup.notify(event.target.checked)} />Check GitHub for updates at launch</label>
            </div>
            <div className="settings-row">
              <span>{setup.version ? 'Agent Office v' + setup.version : 'Agent Office'} · GitHub Releases</span>
              <button type="button" className="control" id="setup-check" onClick={setup.checkUpdates} disabled={setup.checking}>
                {setup.checking ? 'Checking…' : 'Check for updates'}
              </button>
            </div>
            {setup.updateMessage && <p role="status">{setup.updateMessage}</p>}
          </div>}
          <div className="session-summary">
            {session ? <>
              <div className="settings-row">
                <div><h3>Session options</h3><p>Shared by web and desktop windows.</p></div>
                <button type="button" className="control" aria-haspopup="dialog" onClick={configureSession}>
                  Edit options <Icon name="right" size={16} />
                </button>
              </div>
              <dl>
                <div><dt>Task history</dt><dd>{session.history ? 'Saved locally' : 'This session'}</dd></div>
                <div><dt>AI usage metrics</dt><dd>{session.metrics ? 'Saved locally' : 'This session'}</dd></div>
                <div><dt>System usage reports</dt><dd>{session.system ? 'Enabled in Live' : 'Off'}</dd></div>
                <div><dt>Local lead models</dt><dd>{session.efficientLeads ? 'Prefer smaller models' : 'Standard models'}</dd></div>
                <div><dt>Startup prompt</dt><dd>{session.remember ? 'Skip' : 'Ask at startup'}</dd></div>
              </dl>
              <p>System reports cover the whole computer. Readings stay in memory for up to five minutes and clear when you turn reports off or close the last Live window.</p>
            </> : <p role="status">Demo uses sample data. Open setup and connect live to manage session options.</p>}
          </div>
        </section>
        {current === 'tabs' && <TabEditor {...navigation} />}
        <div hidden={current !== 'integrations'}><Integrations connection={connection} agents={agents} office={office} /></div>
        <div hidden={current !== 'cleanup'}><IdleCleanup office={office} live={live} /></div>
        {current === 'terminal' && <TerminalOptions live={live} />}
        <div hidden={current !== 'building'}><BuildingCapacity agents={agents} live={live} capacity={capacity} setCapacity={setCapacity} /></div>
        <details hidden={current !== 'live-team'} className="panel settings-add">
          <summary><Icon name="plus" /> Add an agent</summary>
          <form className="add-agent" onSubmit={async (event) => {
            event.preventDefault()
            const form = event.currentTarget
            const data = new FormData(form)
            const harness = tools.find((t) => t === data.get('harness'))
            const lead = leads.find(a => a.id === data.get('lead'))
            if (harness && lead && await change({
              action: 'add', name: String(data.get('name')),
              role: String(data.get('role')).trim() || lead.department + ' specialist',
              lead: lead.id, harness,
            })) form.reset()
          }}>
            <label>Name<input required name="name" placeholder="Mira" maxLength={24} /></label>
            <label>Role (optional)<input name="role" placeholder="Defaults to team specialist" maxLength={50} /></label>
            <label>Team lead<select name="lead">
              {leads.map((lead) => <option key={lead.id} value={lead.id}>{lead.department} · {lead.name}</option>)}
            </select></label>
            <label>Local harness<select name="harness" defaultValue="OpenCode">
              {tools.map((tool) => <option key={tool}>{tool}</option>)}
            </select></label>
            <button className="control" type="submit" disabled={locked}><Icon name="plus" /> Add specialist</button>
            <p>New specialists receive work from their lead. Each lead needs at least one specialist.</p>
          </form>
          {message && <p role="status">{message}</p>}
        </details>
      <section hidden={current !== 'live-team'} className="panel" id="live-team">
        <div className="panel-head"><h2>Live team {live && '· ' + crew.length}</h2><Icon name="group" /></div>
        {!live && <div className="team-manager">
          <div>
            <strong>Manage roles, skills and models</strong>
            <p>Live mode loads your local roster and the session feeds selected in Integrations.</p>
          </div>
          <button type="button" className="control" onClick={setup?.open ?? configureSession}>
            Switch to Live
          </button>
        </div>}
        {live && <div className="team-manager">
          <label>Agent profile<select value={selected.id} onChange={e => select(e.target.value)}>
            {crew.map(a => <option key={a.id} value={a.id}>{a.name} · {a.role}</option>)}
          </select></label>
          <AgentManager key={selected.id} id={selected.id} office={office} />
          <AgentTools key={'tools-' + selected.id} id={selected.id} office={office} />
        </div>}
        <div className="settings-status">
          <div role="status">{!live ? 'Demo uses sample profiles. Your live roster stays separate.' :
            pause || message || 'Use + to restore a specialist or add a new one. Use − to review who moves to reserve.'}</div>
          {live && !pause && mission && <p>New specialists on teams Atlas selected can join at the next planning step or handoff. Current assignments stay protected.</p>}
        </div>
        {live && leads.map(lead => {
          const team = crew.filter(a => a.parentAgentId === lead.id)
          const candidate = team.length > 1 ? team.findLast(a => !held.has(a.id)) : undefined
          const increase = nextSpecialist(lead, roster)
          const plus = increase.action === 'add'
            ? 'Add ' + increase.name + ' to ' + lead.department + ' · ' + increase.role
            : 'Restore ' + member(increase.id)?.name + ' to ' + lead.department
          const minus = candidate ? 'Move ' + candidate.name + ' to reserve'
            : team.length === 1 ? 'Keep at least one specialist' : 'All specialists are protected'
          return <section key={lead.id} className="settings-team">
            <header>
              <h3>{lead.department} <small>Lead · {lead.name}</small></h3>
              <div className="team-size" role="group" aria-label={lead.department + ' specialists'}>
                <button disabled={locked || !candidate} type="button" title={minus} aria-label={minus}
                  aria-haspopup="dialog" onClick={() => candidate && reviewRemoval(candidate)}><Icon name="minus" /></button>
                <span>{team.length} <span className="sr-only">{team.length === 1 ? 'specialist' : 'specialists'}</span></span>
                <button type="button" title={plus} aria-label={plus} disabled={locked}
                  onClick={() => change(increase)}><Icon name="plus" /></button>
              </div>
            </header>
            {team.map(agent => {
              const state = mission?.meeting?.includes(agent.id) ? 'Meeting'
                : mission?.checkIn?.manager === agent.id ? 'Checking in'
                : mission?.active === agent.id || mission?.parallel?.includes(agent.id) ? 'Working'
                : assignments.has(agent.id) ? 'Assigned'
                : held.has(agent.id) ? 'Protected' : ''
              return <div key={agent.id}>
                <Portrait agent={agent} size={34} />
                <div><b>{agent.name}</b><small>{agent.role} · {agent.harness}</small></div>
                {state ? <span className="team-busy">{state}</span>
                  : <button type="button" aria-haspopup="dialog" disabled={locked || team.length === 1}
                      aria-label={'Remove ' + agent.name} onClick={() => reviewRemoval(agent)}>Remove</button>}
              </div>
            })}
          </section>
        })}
        {live && !!roster.removed.length && <div className="settings-team">
          <header><h3>On reserve · {roster.removed.length}</h3></header>
          {roster.removed.map(id => {
            const agent = member(id)
            return agent && <div key={id}>
              <Portrait agent={agent} size={34} />
              <div><b>{agent.name}</b><small>{agent.department} · {agent.role}</small></div>
              <button type="button" disabled={locked} aria-label={'Restore ' + agent.name}
                onClick={() => change({ action: 'restore', id })}>Restore</button>
            </div>
          })}
        </div>}
      </section>
      </div>
      <dialog className="panel settings-reserve" ref={dialog} onClose={() => remove(undefined)}
        aria-labelledby="reserve-heading" aria-describedby="reserve-person reserve-impact">
        <div className="panel-head"><h2 id="reserve-heading">Move to reserve?</h2></div>
        {removing && <div className="reserve-details">
          <Portrait agent={removing} size={44} />
          <div id="reserve-person"><b>{removing.name}</b><p>{removing.department} · {removing.role}</p></div>
        </div>}
        <p id="reserve-impact">You can restore this specialist later. Task credits stay in history, but removing them permanently clears their private chat.</p>
        {removing && (pause || message || !canRemove) && <p role="alert">{pause || message || 'This specialist can no longer be removed.'}</p>}
        <footer>
          <button type="button" className="control" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="button" className="control" disabled={locked || !canRemove}
            onClick={() => removing && change({ action: 'remove', id: removing.id })}>Confirm removal</button>
        </footer>
      </dialog>
    </div>
  )
}
