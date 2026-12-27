import { useState } from 'react'
import type { AtlasController } from '../hooks/useAtlas'
import { agentTools, type ToolAction, type ToolStatus } from '../types/agentTools'
import { Icon } from './Icon'
import './agentTools.css'

const time = (at: number) => new Date(at).toLocaleTimeString()
function label(s: ToolStatus | undefined) {
  if (!s) return 'Off'
  if (s.state === 'disconnected') return 'Disconnected'
  if (s.state === 'connecting') return 'Connecting…'
  if (s.checking) return 'Checking…'
  if (s.executing) return 'Calling tool'
  if (s.inUse) return 'In use'
  return s.state === 'ready' ? 'Ready' : 'Connected'
}

export function AgentTools({ id, office, screen = false }: {
  id: string; office: AtlasController; screen?: boolean
}) {
  const [error, fail] = useState('')
  const source = office.toolAccess
  const connected = office.connected && !!source
  const states = source?.states.filter(s => s.id === id) ?? []
  const history = source?.events.filter(e => e.id === id).slice(0, 5) ?? []
  async function change(tool: ToolAction['tool'], action: ToolAction['action']) {
    fail('')
    const message = await office.submit({ toolAccess: { id, tool, action } })
    if (message) fail(message)
  }
  const inUse = states.filter(s => s.executing || s.inUse).length
  const count = states.filter(s => s.state === 'connected').length
  const subtitle = !connected ? 'Status unavailable' :
    inUse ? inUse + ' in use' : states.length + ' enabled · ' + count + ' MCP connected'
  if (screen) return <section className="screen-tools">
    <h4>Plugins &amp; MCP</h4><small>{subtitle}</small>
    {connected && states.map(s => <p key={s.tool}>
      {agentTools.find(t => t.id === s.tool)?.name} · {label(s)} · {s.uses} uses</p>)}
  </section>
  return <details className="agent-tools">
    <summary>
      <span>Plugins &amp; MCP<small>{subtitle}</small></span>
      <Icon name="down" size={16} />
    </summary>
    {!connected ? <p role="status">{office.connected ? 'Update the local server to manage access.' :
      'Reconnecting. Live tool status is unavailable.'}</p> : <>
      <p>Applies to this agent’s next local task step or chat. Disable to stop future calls. Context already delivered stays in that turn.</p>
      {agentTools.filter(t => t.id !== 'office_portraits').map(t => {
        const s = states.find(row => row.tool === t.id)
        const ready = s?.state === 'ready' || s?.state === 'connected'
        return <div className="tool-row" key={t.id}>
          <div className="tool-title">
            <div><strong>{t.name}</strong><small>{t.kind} · <span data-state={s?.state}>{label(s)}</span></small></div>
            <button className="tool-switch" type="button" role="switch" aria-label={t.name}
              aria-checked={!!s} disabled={office.sending} onClick={() => change(t.id, s ? 'disable' : 'enable')}>
              <span aria-hidden="true" />
            </button>
          </div>
          <p>{t.description}</p>
          {s && <div className="tool-usage">
            <small>
              {s.tool === 'office_portraits' ? (ready ? 'generate_portrait · locked' : 'Discovery only') :
                s.uses + (s.uses === 1 ? ' agent use' : ' agent uses')}
              {s.usedAt && <> · Last {time(s.usedAt)}</>}
              {s.tool === 'office-utils' && s.operation && <span>{s.operation}</span>}
              {s.checkedAt && <span>Checked {time(s.checkedAt)}</span>}
            </small>
            {s.state === 'disconnected' ?
              <button type="button" disabled={office.sending} onClick={() => change(t.id, 'retry')}>Reconnect</button> :
              ready && s.tool !== 'office_portraits' &&
              <button type="button" aria-label={'Check ' + t.name} disabled={office.sending || s.checking || !!s.executing}
                onClick={() => change(t.id, 'check')}>Check</button>}
          </div>}
        </div>
      })}
      {error && <p role="alert">{error}</p>}
      <div className="tool-history">
        <strong>Recent activity</strong>
        <p>Since server start. Checks are counted separately from agent use.</p>
        {history.length === 0 && <small>No activity yet.</small>}
        {history.map((e, i) => <div key={i}>
          <time dateTime={new Date(e.at).toISOString()}>{time(e.at)}</time>
          <span>{agentTools.find(t => t.id === e.tool)?.name} · {e.event}</span>
        </div>)}
      </div>
    </>}
  </details>
}
