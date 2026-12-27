import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { integrationKey, integrationKinds, loadIntegrations, validName, type Integration } from '../engine/integrations'
import type { Agent } from '../types/agent'
import type { useAgents } from '../hooks/useAgents'
import type { AtlasController } from '../hooks/useAtlas'
import { sourceNames } from '../types/feed'
import { Icon } from './Icon'

interface Props {
  connection: ReturnType<typeof useAgents>['connection']
  agents: Agent[]
  office: AtlasController
}

export function Integrations({ connection, agents, office }: Props) {
  const { enabled, selectSources, live, error, sources, loading } = connection
  const [items, setItems] = useState(loadIntegrations)
  const { state } = useLocation()
  const incoming = state?.plugin
  const [draft, edit] = useState<Integration | undefined>(() => validName(incoming)
    ? { name: incoming, kind: state?.kind === 'MCP server' ? 'MCP server' : 'Plugin', agent: '', tracked: true } : undefined)
  const [index, select] = useState(-1)
  const [message, report] = useState('')
  const [removed, undo] = useState<Integration>()
  const residents = agents.filter(a => a.id.startsWith('office:'))
  const assigned = (id: string) => residents.find(a => a.id === id)?.name ?? (id ? 'Unavailable agent' : 'Whole office')
  function save(rows: Integration[]) {
    try {
      localStorage.setItem(integrationKey, JSON.stringify(rows))
      setItems(rows)
      report('')
      undo(undefined)
      return true
    } catch {
      report('Could not save on this browser. Check storage permissions.')
      return false
    }
  }
  function start(i = -1) {
    select(i)
    edit(items[i] ?? { name: '', kind: 'Plugin', agent: '', tracked: true })
    report('')
    undo(undefined)
  }
  return <section className="panel integrations" aria-label="Integrations">
    <div className="panel-head"><h2>Integrations</h2><Icon name="chip" /></div>
    <div className="integration-body">
      <h3>Session feeds</h3>
      <p>Choose the sources shown in Live mode on this browser. Usage reports and the background monitor run separately.</p>
      {sourceNames.map(name => {
        const checked = enabled.includes(name)
        const src = sources.find(s => s.name === name)
        return <label className="feed-row" key={name}>
          <input type="checkbox" checked={checked} onChange={() => {
            try { selectSources(checked ? enabled.filter(s => s !== name) : [...enabled, name]) }
            catch { report('Could not save feed preferences.') }
          }} />
          {name}
          <small>{!checked ? 'Off' : !live ? 'On in Live' : error ? 'Unavailable' :
            loading ? 'Checking…' : src?.note ?? (src ? src.count + (src.count === 1 ? ' session' : ' sessions') : 'Unknown')}</small>
        </label>
      })}
      <div className="config-row integration-title">
        <h3>Plugins, MCP & services</h3>
        {!draft && <button className="control" type="button" onClick={() => start()}><Icon name="plus" size={14} />Add</button>}
      </div>
      <p>Use <Link to="/settings#live-team" className="underline">Team &amp; agents → Plugins &amp; MCP</Link> to grant access and check usage for one agent.
        This inventory holds names only. Keep keys and commands out.</p>
      {items.map((entry,i) => <div key={i} className="integration-item">
        <div><strong>{entry.name}</strong>
          <small>{entry.kind} · {assigned(entry.agent)} · {entry.tracked ? 'Tracked' : 'Hidden'}</small>
        </div>
        <button type="button" className="control" aria-label={'Edit ' + entry.name} onClick={() => start(i)}>Edit</button>
      </div>)}
      {draft && <form className="agent-config" onSubmit={e => {
        e.preventDefault()
        const name = draft.name.trim()
        if (!validName(name)) return report('Enter a short display name. Leave out URLs, commands and credentials.')
        if (items.some((row,i) => i !== index && row.name.toLowerCase() === name.toLowerCase() &&
          row.kind === draft.kind && row.agent === draft.agent)) return report('Already listed for this assignment.')
        const next = [...items]
        next[index < 0 ? next.length : index] = { ...draft, name }
        if (save(next)) edit(undefined)
      }}>
        <label>Type<select value={draft.kind} onChange={e => {
          const kind = integrationKinds.find(k => k === e.target.value)
          if (kind) edit({ ...draft, kind })
        }}>{integrationKinds.map(k => <option key={k}>{k}</option>)}</select></label>
        <label>Display name<input required maxLength={80} placeholder={draft.kind === 'MCP server' ? 'office-utils' : 'e.g. Blender'}
          value={draft.name} onChange={e => edit({ ...draft, name: e.target.value })} /></label>
        <label>Show on<select value={draft.agent} onChange={e => edit({ ...draft, agent: e.target.value })}>
          <option value="">Whole office</option>
          {draft.agent && !residents.some(a => a.id === draft.agent) && <option value={draft.agent}>Unavailable agent</option>}
          {residents.map(a => <option key={a.id} value={a.id}>{a.name} · {a.department}</option>)}
        </select></label>
        <label className="feed-row"><input type="checkbox" checked={draft.tracked}
          onChange={e => edit({ ...draft, tracked: e.target.checked })} />Show on profiles</label>
        <div className="config-row">
          <button className="control primary-config">Save</button>
          <button type="button" className="control" onClick={() => { edit(undefined); report('') }}>Cancel</button>
          {index >= 0 && <button type="button" className="reset-config" onClick={() => {
            if (save(items.filter((_,i) => i !== index))) { undo(items[index]); edit(undefined) }
          }}>Remove</button>}
        </div>
      </form>}
      {removed && <p role="status">{removed.name} removed. <button className="reset-config" type="button"
        onClick={() => save([...items, removed])}>Undo</button></p>}
      {message && <p role="alert">{message}</p>}
      <div className="integration-links">
        <Link to="/review#project" state={{ view: 'Plugins' }}>Inspect project plugins &amp; MCP <Icon name="right" size={15} /></Link>
        <Link to="/servers">Manage service checks {live && office.connected && office.services &&
          '· ' + office.services.services.length} <Icon name="right" size={15} /></Link>
      </div>
    </div>
  </section>
}
