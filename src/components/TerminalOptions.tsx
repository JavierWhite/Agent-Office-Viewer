import { useEffect, useState } from 'react'
import { localRequest } from '../hooks/useAtlas'
import { terminalRisks, type ApprovedCommand, type TerminalMode, type TerminalSettings } from '../types/terminal'
import './terminalOptions.css'

const modes: { id: TerminalMode; label: string; detail: string }[] = [
  { id: 'default', label: 'Default rules', detail: 'Block every kind of command below until you turn it on.' },
  {
    id: 'history', label: 'Auto-allow commands I approved in chats',
    detail: 'Also run a blocked command if you approved the same command, in the same folder, in a Claude Code or Codex chat in the last 90 days.',
  },
]

function Approved() {
  const [commands, setCommands] = useState<ApprovedCommand[]>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    let current = true
    localRequest<{ commands: ApprovedCommand[] }>('/api/terminal', { action: 'approved' })
      .then(value => { if (current) setCommands(value.commands) })
      .catch(() => { if (current) fail(true) })
    return () => { current = false }
  }, [])
  if (failed) return <p role="alert">Could not read your chat history. Reopen this page to try again.</p>
  if (!commands) return <p role="status">Reading your chat history…</p>
  if (!commands.length) return <p>No approved commands found yet, so the default rules still apply to everything.</p>
  return <details>
    <summary>{commands.length === 1 ? '1 approved command' : commands.length + ' approved commands'}</summary>
    <ul className="terminal-approved">
      {commands.map(item => <li key={item.folder + '\n' + item.command}>
        <code>{item.command}</code>
        <p>{item.folder} · {item.source} · {new Date(item.at).toLocaleDateString()}</p>
      </li>)}
    </ul>
  </details>
}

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
  async function change(update: Partial<TerminalSettings>, done: string) {
    if (!settings || saving) return
    save(true)
    fail('')
    report('')
    try {
      setSettings(await localRequest<TerminalSettings>('/api/terminal', { action: 'configure', ...update }))
      report(done)
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : 'Could not save terminal options.')
    } finally { save(false) }
  }
  return <section className="panel terminal-options" aria-label="Terminal">
    <div className="panel-head">
      <h2>Terminal</h2>
      {settings && <small>{settings.allow.length ? settings.allow.length + ' allowed'
        : settings.mode === 'history' ? 'Chat approvals allowed' : 'All blocked'}</small>}
    </div>
    <div>
      <p>The terminal in Human review is a real shell. These commands can cause lasting damage, so they are blocked until you turn them on. Changes apply at once, also to open terminals.</p>
      {!live && <p role="status">Open Live mode to change terminal options.</p>}
      {live && settings && <fieldset disabled={saving}>
        <legend>Rules</legend>
        {modes.map(mode => <div key={mode.id}>
          <label>
            <input type="radio" name="terminal-mode" checked={settings.mode === mode.id} aria-describedby={'mode-' + mode.id}
              onChange={() => void change({ mode: mode.id }, mode.label + (mode.id === 'default' ? ' are on.' : ' is on.'))} />
            {mode.label}
          </label>
          <p id={'mode-' + mode.id}>{mode.detail}</p>
        </div>)}
        {settings.mode === 'history' && <Approved />}
      </fieldset>}
      {live && settings && <ul>
        {terminalRisks.map(risk => <li key={risk.id}>
          <label>
            <input type="checkbox" checked={settings.allow.includes(risk.id)} disabled={saving}
              aria-describedby={'risk-' + risk.id} onChange={event => void change({
                allow: event.target.checked ? [...settings.allow, risk.id] : settings.allow.filter(id => id !== risk.id),
              }, risk.label + (event.target.checked ? ' is now allowed.' : ' is now blocked.'))} />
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
