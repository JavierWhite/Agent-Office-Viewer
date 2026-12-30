import { useRef, useState } from 'react'
import { finishedSessions, spareSpecialists, type Cleared, type SpareSpecialist } from '../engine/tidy'
import type { AtlasController } from '../hooks/useAtlas'
import type { Agent } from '../types/agent'
import { Icon } from './Icon'
import './clearAgents.css'

interface Props {
  agents: Agent[]
  office: AtlasController
  clear: (agents: Agent[]) => Cleared
  restore: (previous: Cleared) => void
}
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's')

export function ClearAgents({ agents, office, clear, restore }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  // Freeze the list on open. Only what was shown is removed.
  const [plan, setPlan] = useState<{ sessions: Agent[]; spare: SpareSpecialist[] }>()
  const [withSessions, chooseSessions] = useState(true)
  const [withTeam, chooseTeam] = useState(true)
  const [error, fail] = useState('')
  const [undo, setUndo] = useState<{ previous?: Cleared; ids: string[]; text: string }>()
  const blocked = !office.connected ? 'Reconnecting to the office. The team cannot change yet.'
    : office.chatAgent || ['pending', 'running'].includes(office.vote?.status ?? '') ||
      office.missions.some(m => m.status === 'running' || m.status === 'review')
      ? 'Finish the active task, approval, chat or staffing vote to change the team.' : ''
  const sessions = finishedSessions(agents)
  const spare = spareSpecialists(agents, office.missions)
  const team = withTeam && !blocked ? plan?.spare ?? [] : []
  const visitors = withSessions ? plan?.sessions ?? [] : []
  async function apply() {
    const ids = team.map(({ agent }) => agent.id)
    if (ids.length) {
      const message = await office.submit({ roster: { action: 'tidy', ids } })
      if (message) { fail(message); return }
    }
    let previous: Cleared | undefined
    try { if (visitors.length) previous = clear(visitors) } catch {
      fail('Could not save cleared sessions on this browser. Check storage permissions.')
      return
    }
    setUndo({ previous, ids, text: plural(ids.length + visitors.length, 'agent') + ' cleared.' })
    dialog.current?.close()
  }
  async function revert() {
    if (!undo) return
    if (undo.ids.length) {
      const message = await office.submit({ roster: { action: 'untidy', ids: undo.ids } })
      if (message) { fail(message); return }
    }
    if (undo.previous) restore(undo.previous)
    fail('')
    setUndo(undefined)
  }
  return <div className="clear-agents">
    <button type="button" className="control" aria-haspopup="dialog" disabled={!sessions.length && !spare.length}
      onClick={() => {
        setPlan({ sessions, spare })
        chooseSessions(true)
        chooseTeam(true)
        fail('')
        setUndo(undefined)
        dialog.current?.showModal()
      }}><Icon name="check" size={15} />Clear finished &amp; unused</button>
    {undo && <p role="status">{undo.text} <button type="button" className="reset-config" disabled={office.sending}
      onClick={() => void revert()}>Undo</button></p>}
    {error && undo && <p role="alert">{error}</p>}
    <dialog ref={dialog} className="panel clear-dialog" aria-labelledby="clear-heading" onClose={() => setPlan(undefined)}>
      <div className="panel-head"><h2 id="clear-heading">Clear finished and unused agents?</h2></div>
      {plan && <div className="clear-body">
        {plan.sessions.length > 0 && <label>
          <input type="checkbox" checked={withSessions} onChange={e => chooseSessions(e.target.checked)} />
          <span><b>{plural(plan.sessions.length, 'finished or inactive session')}</b>
            <small>Hidden from the office on this browser. A session returns if it becomes active again.</small></span>
        </label>}
        {plan.spare.length > 0 && <label>
          <input type="checkbox" checked={withTeam && !blocked} disabled={!!blocked} onChange={e => chooseTeam(e.target.checked)} />
          <span><b>{plural(plan.spare.length, 'idle specialist')}</b>
            <small>{blocked || 'Moved to reserve. Restore them any time in Settings.'}</small></span>
        </label>}
        {plan.spare.length > 0 && !blocked && <ul aria-label="Idle specialists">
          {plan.spare.map(({ agent, used }) => <li key={agent.id}>{agent.name}<small>{used ? 'Finished' : 'Unused'}</small></li>)}
        </ul>}
        <p>Logs and usage totals are kept. Atlas, team leads, one specialist per team, failed sessions and anyone working stay.</p>
        {error && <p role="alert">{error}</p>}
      </div>}
      <footer>
        <button type="button" className="control" onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="control primary-config" disabled={office.sending || !(team.length + visitors.length)}
          onClick={() => void apply()}>Clear {team.length + visitors.length}</button>
      </footer>
    </dialog>
  </div>
}
