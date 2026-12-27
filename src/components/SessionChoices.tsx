import { useEffect, useRef, useState } from 'react'
import type { OfficeSession, SessionOptions } from '../types/sessionOptions'
import { Icon, type IconName } from './Icon'
import './sessionChoices.css'

const choices: { key: keyof Omit<SessionOptions, 'remember'>; title: string; icon: IconName; text: string }[] = [
  { key: 'history', title: 'Keep task history', icon: 'history',
    text: 'Load and save reports, archives and pending changes on this computer.' },
  { key: 'metrics', title: 'Keep usage metrics', icon: 'stats',
    text: 'Save model, token and cost totals without prompts.' },
  { key: 'system', title: 'Allow system usage reports', icon: 'servers',
    text: 'In Live mode, sample CPU, memory and available GPU load every 5 seconds. Human Review keeps 5 minutes in memory. Turn off to clear.' },
  { key: 'efficientLeads', title: 'Use smaller local models for leads', icon: 'chip',
    text: 'Prefer Gemma for routine decisions and limit extra reasoning. Fixed models stay unchanged.' },
]

async function request(body: object): Promise<OfficeSession> {
  const res = await fetch('/api/session', {
    method: 'POST', headers: { 'X-Agent-Office': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
  })
  const data = await res.json()
  if (!res.ok || !Number.isSafeInteger(data?.revision)) throw Error(data?.error || 'Session settings unavailable.')
  return data
}

export async function openSession() {
  const key = 'office.window'
  let id = sessionStorage.getItem(key)
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) {
    id = crypto.randomUUID()
    sessionStorage.setItem(key, id)
  }
  return request({ action: 'open', window: id })
}

interface Props {
  current: OfficeSession
  initial: boolean
  close: (value?: OfficeSession, project?: boolean) => void
}

export function SessionChoices({ current, initial, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<SessionOptions>(() => ({
    history: current.history, metrics: current.metrics, system: current.system === true,
    efficientLeads: current.efficientLeads, remember: current.remember,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  async function apply(project = false) {
    if (busy) return
    setBusy(true)
    try {
      close(await request({ ...draft, revision: current.revision }), project)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save. Try again.')
      setBusy(false)
    }
  }
  return (
    <dialog ref={ref} className="panel session-dialog" aria-labelledby="session-title"
      onCancel={e => { e.preventDefault(); if (!busy) close() }}>
      <form onSubmit={e => { e.preventDefault(); void apply() }}>
        <div className="panel-head">
          <h2 id="session-title">{initial ? 'Start your session' : 'Session options'}</h2>
          <button type="button" aria-label="Keep current choices" disabled={busy} onClick={() => close()}>
            <Icon name="close" />
          </button>
        </div>
        <div className="session-body">
          <p>Choose what Agent Office saves. These settings apply to web and desktop.</p>
          <fieldset disabled={busy}>
            {choices.map(({ key, title, icon, text }) => (
              <label key={key}>
                <Icon name={icon} size={20} />
                <span><strong>{title}</strong><small>{text}</small></span>
                <input type="checkbox" checked={draft[key]} aria-label={title}
                  onChange={e => setDraft({ ...draft, [key]: e.target.checked })} />
              </label>
            ))}
          </fieldset>
          <p className="session-notice"><Icon name="shield" />
            <span>{draft.history
              ? 'Session-only reports stay separate from saved reports.'
              : 'Unsaved reports and proposals end with this session. Previously saved files stay intact.'}
              {' '}Project workflows always need approval.</span>
          </p>
          <label className="remember-session">
            <input type="checkbox" disabled={busy} checked={draft.remember}
              onChange={e => setDraft({ ...draft, remember: e.target.checked })} />
            Remember choices and skip this screen
          </label>
          {(error || current.warning) && <p role="alert">{error || current.warning}</p>}
          <div className="session-actions">
            {initial
              ? <button type="button" disabled={busy} onClick={() => void apply(true)}>Start with a project</button>
              : <button type="button" disabled={busy} onClick={() => close()}>Cancel</button>}
            <button type="submit" disabled={busy} className="control">
              {busy ? 'Saving…' : initial ? 'Start session' : 'Apply choices'} <Icon name="right" />
            </button>
          </div>
        </div>
      </form>
    </dialog>
  )
}
