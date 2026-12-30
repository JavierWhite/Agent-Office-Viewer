import { useEffect, useState } from 'react'
import { localRequest } from '../hooks/useAtlas'
import { terminalRisks, type TerminalRisk, type TerminalSettings } from '../types/terminal'
import './terminalOptions.css'

export function TerminalOptions({ live }: { live: boolean }) {
  const [settings, setSettings] = useState<TerminalSettings>()
  const [saving, save] = useState(false)
  const [message, report] = useState('')
  const [error, fail] = useState('')
  useEffect(() => {
    if (!live) return
    let current = true
    localRequest<TerminalSettings>('/api/terminal', { action: 'settings' })
      .then(value => { if (current) setSettings(value) })
      .catch(() => { if (current) fail('Terminal options are unavailable. Reopen this page to try again.') })
    return () => { current = false }
  }, [live])
  async function change(id: TerminalRisk, on: boolean) {
    if (!settings || saving) return
    save(true)
    fail('')
    report('')
    try {
      const allow = on ? [...settings.allow, id] : settings.allow.filter(item => item !== id)
      setSettings(await localRequest<TerminalSettings>('/api/terminal', { action: 'configure', allow }))
      report(terminalRisks.find(risk => risk.id === id)!.label + (on ? ' is now allowed.' : ' is now blocked.'))
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : 'Could not save terminal options.')
    } finally { save(false) }
  }
  return <section className="panel terminal-options" aria-label="Terminal">
    <div className="panel-head">
      <h2>Terminal</h2>
      {settings && <small>{settings.allow.length ? settings.allow.length + ' allowed' : 'All blocked'}</small>}
    </div>
    <div>
      <p>The terminal in Human review is a real shell. These commands can cause lasting damage, so they are blocked until you turn them on. Changes apply at once, also to open terminals.</p>
      {!live && <p role="status">Open Live mode to change terminal options.</p>}
      {live && settings && <ul>
        {terminalRisks.map(risk => <li key={risk.id}>
          <label>
            <input type="checkbox" checked={settings.allow.includes(risk.id)} disabled={saving}
              aria-describedby={'risk-' + risk.id} onChange={event => void change(risk.id, event.target.checked)} />
            Allow: {risk.label}
          </label>
          <p id={'risk-' + risk.id}>{risk.detail}</p>
        </li>)}
      </ul>}
      <p>This check looks at the commands you type. It prevents accidents and is not a security barrier: scripts and programs you start can still change or delete files.</p>
      {error && <p role="alert">{error}</p>}
      <p role="status">{message}</p>
    </div>
  </section>
}
