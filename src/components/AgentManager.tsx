import { useId, useState } from 'react'
import { member, type Member } from '../data/crew'
import type { AtlasController } from '../hooks/useAtlas'
import { localModel, localModels, managerModel, tools, type AgentProfile } from '../types/atlas'
import { Icon } from './Icon'

interface Props {
  id: string
  office: AtlasController
}

function initial(person: Member): AgentProfile {
  return {
    harness: person.harness, role: person.role ?? '', skills: [...person.skills],
    deployment: 'auto', model: localModel,
  }
}

export function AgentManager({ id, office }: Props) {
  const person = member(id)
  const skillInput = useId()
  const [draft, edit] = useState<AgentProfile>()
  const [expected, compare] = useState<AgentProfile | null>(null)
  const [skill, type] = useState('')
  const [error, fail] = useState('')
  const [confirmation, report] = useState('')
  if (!person) return null
  const blocked = !office.connected ? 'Reconnecting to the office…'
    : !office.profileEditing ? 'Refresh the local Agent Office server to edit profiles.'
    : office.chatAgent || ['pending', 'running'].includes(office.vote?.status ?? '') ||
      office.missions.some(m => ['running','review'].includes(m.status))
      ? 'Finish the active task, approval, chat or staffing vote before saving.' : ''
  const locked = !!blocked || office.sending
  if (!draft) return <div className="profile-action">
    <button type="button" className="control w-full" onClick={() => {
      const saved = office.roster?.profiles?.[id] ?? null
      compare(saved)
      edit(saved ?? initial(person))
      type('')
      fail('')
      report('')
    }}><Icon name="gear" size={16} /> Manage agent</button>
    {confirmation && <small role="status">{confirmation}</small>}
  </div>

  const hosted = draft.deployment === 'cloud'
  function addSkill(current: AgentProfile) {
    const label = skill.trim()
    if (!label) return current
    if (current.skills.some(s => s.toLowerCase() === label.toLowerCase())) {
      fail('That skill is already listed.')
      return
    }
    if (current.skills.length >= 24) { fail('Remove a skill before adding another.'); return }
    if (!/^[\p{L}\d][\p{L}\d +#&/.-]{0,49}$/u.test(label)) {
      fail('Use a short skill name such as C++, CI/CD or UI testing.')
      return
    }
    fail('')
    type('')
    const next = { ...current, skills: [...current.skills, label] }
    edit(next)
    return next
  }
  async function save(next: AgentProfile | null | undefined) {
    if (locked || next === undefined) return
    const message = await office.submit({ roster: { action: 'profile', id, expected, profile: next } })
    if (message) { fail(message); return }
    edit(undefined)
    report(next ? 'Saved for future assignments.' : 'Original profile restored.')
  }
  return <form className="agent-config" aria-label={'Manage ' + person.name} onSubmit={e => {
    e.preventDefault()
    void save(addSkill(draft))
  }}>
    <header><strong>Manage {person.name}</strong>
      <button type="button" className="icon-btn" aria-label="Cancel profile edit" onClick={() => edit(undefined)}>
        <Icon name="close" size={17} />
      </button>
    </header>
    <label>Role<input required maxLength={50} value={draft.role}
      onChange={e => edit({ ...draft, role: e.target.value })} /></label>
    <label>Harness<select value={draft.harness} disabled={hosted} onChange={e => {
      const harness = tools.find(h => h === e.target.value)
      if (harness) edit({ ...draft, harness })
    }}>{tools.map(h => <option key={h}>{h}</option>)}</select></label>
    <label>Deployment<select value={draft.deployment} onChange={e => {
      const deployment = e.target.value
      if (deployment === 'cloud') edit({ ...draft, deployment, model: managerModel, harness: 'Codex' })
      else if (deployment === 'auto' || deployment === 'local') edit({ ...draft, deployment, model: localModel })
    }}>
      <option value="auto">Automatic · local team</option>
      <option value="local">Local · fixed model</option>
      {person.rank === 'ceo' && <option value="cloud">Cloud · GPT-6 via Codex</option>}
    </select></label>
    <label>Model<select value={draft.deployment === 'auto' ? '' : draft.model} disabled={hosted}
      onChange={e => edit({ ...draft, model: e.target.value || localModel, deployment: e.target.value ? 'local' : 'auto' })}>
      {hosted ? <option>{managerModel}</option> : <>
        <option value="">Automatic · Atlas routing</option>
        {localModels.map(m => <option key={m} value={m}>{m}{office.connected && office.installedModels &&
          (office.installedModels.includes(m) ? ' · installed' : ' · missing')}</option>)}
      </>}
    </select></label>
    <small>{hosted ? 'Enable GPT-6 separately on the task to send a brief to Codex. Provider charges may apply.'
      : draft.deployment === 'local' ? 'Use an installed Ollama model. Saving never downloads a model.'
      : 'Uses ' + localModel + ' unless Atlas assigns another local model.'}
      {person.rank === 'ceo' && !hosted && ' The task switch can override this preference.'} Chat and staffing votes stay local.</small>
    {!hosted && draft.deployment === 'local' && office.connected && !office.installedModels?.includes(draft.model) &&
      <small role="status">{office.installedModels ? 'This model is missing. Assignments will fail until it is available.'
        : 'Could not verify local availability.'}</small>}
    <div><label htmlFor={skillInput}>Skills</label><span className="config-row">
      <input id={skillInput} placeholder="Add a skill" maxLength={50} value={skill} onChange={e => type(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); addSkill(draft) }
        }} />
      <button type="button" className="control" aria-label="Add skill" disabled={!skill.trim()}
        onClick={() => addSkill(draft)}><Icon name="plus" size={16} /></button>
    </span></div>
    <div className="skill-tags">{draft.skills.map(s =>
      <button type="button" key={s} className="chip" aria-label={'Remove skill ' + s}
        onClick={() => { fail(''); edit({ ...draft, skills: draft.skills.filter(x => s !== x) }) }}>
        {s} <Icon name="close" size={13} />
      </button>)}</div>
    <small>Role and skills guide delegation. They grant no tool permissions.</small>
    {(blocked || error) && <small role="alert">{blocked || error}</small>}
    <div className="config-row">
      <button className="control primary-config" disabled={locked}>Save profile</button>
      <button type="button" className="control" onClick={() => edit(undefined)}>Cancel</button>
    </div>
    {expected && <button type="button" className="reset-config" disabled={locked}
      onClick={() => save(null)}>Restore original profile</button>}
  </form>
}
