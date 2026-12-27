import { useState } from 'react'
import type { AtlasController } from '../hooks/useAtlas'
import { maxIdleMinutes, type IdlePolicy } from '../types/idleCleanup'
import './idleCleanup.css'

function duration(seconds: number) {
  if (seconds < 60) return seconds ? seconds + 's' : 'Due'
  if (seconds < 3600) return Math.floor(seconds / 60) + ' min' + (seconds % 60 ? ' ' + seconds % 60 + 's' : '')
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 60) return minutes + ' min'
  return Math.floor(minutes / 60) + 'h' + (minutes % 60 ? ' ' + minutes % 60 + 'm' : '')
}

export function IdleCleanup({ office, live }: { office: AtlasController; live: boolean }) {
  const state = live && office.connected ? office.idleCleanup : undefined
  const [draft, edit] = useState<{ original: IdlePolicy; enabled: boolean; scope: IdlePolicy['scope']; minutes: string }>()
  const [message, report] = useState('')
  const [error, fail] = useState('')
  const saved = state?.policy
  const form = draft ?? (saved && { ...saved, original: saved, minutes: String(saved.minutes) })
  const stale = saved && draft && (saved.enabled !== draft.original.enabled || saved.scope !== draft.original.scope ||
    saved.minutes !== draft.original.minutes)
  function change(next: typeof draft) {
    edit(next)
    fail('')
    report('')
  }
  return <section className="panel idle-cleanup" aria-label="Idle cleanup">
    <div className="panel-head">
      <h2>Idle cleanup</h2>
      {saved && <small>{saved.enabled ? 'On' : 'Off'}</small>}
    </div>
    {state && saved && form ? <>
      <form onSubmit={async event => {
        event.preventDefault()
        if (stale || office.sending) return
        const result = await office.submit({ idleCleanup: {
          enabled: form.enabled, minutes: form.enabled ? Number(form.minutes) : saved.minutes, scope: form.scope,
        } })
        if (result) { fail(result); return }
        change(undefined)
        report(form.enabled ? 'Cleanup saved. Idle timers will restart.' : 'Idle cleanup is off.')
      }}>
        <label className="feed-row">
          <input type="checkbox" checked={form.enabled} onChange={e => change({ ...form, enabled: e.target.checked })} />
          Automatically remove idle agents
        </label>
        <p>Moves specialists to reserve. Restore them in Live team. Task credits stay in history.</p>
        {form.enabled && <>
          <label>Idle time in minutes
            <input type="number" inputMode="numeric" required min={1} max={maxIdleMinutes} step={1}
              value={form.minutes} onChange={e => change({ ...form, minutes: e.target.value })} />
          </label>
          <label>Apply to
            <select value={form.scope} onChange={e => change({ ...form, scope: e.target.value === 'all' ? 'all' : 'custom' })}>
              <option value="custom">Added specialists only</option>
              <option value="all">All specialists</option>
            </select>
          </label>
          <p>Choose 1 to 43,200 minutes. Atlas, leads, visitors and one specialist per team are protected.
            Timers reset during office work, after a restart or if a check is missed.
            The local server runs cleanup even with the dashboard closed.</p>
        </>}
        <div className="config-row">
          <button type="submit" className="control" disabled={office.sending || !!stale || (!draft && !state.issue)}>
            Save cleanup
          </button>
          {draft && <button type="button" className="reset-config" onClick={() => change(undefined)}>
            {stale ? 'Reload settings' : 'Cancel'}
          </button>}
        </div>
        {(stale || error || state.issue) && <p role="alert">{stale ? 'The policy changed in another tab. Reload settings.' :
          error || state.issue}</p>}
        {message && !stale && <p role="status">{message}</p>}
      </form>
      {saved.enabled && <div className="idle-timers">
        <strong>{saved.scope === 'all' ? 'All specialists' : 'Added specialists'} · {duration(saved.minutes * 60)}</strong>
        <p>{state.paused ? 'Paused during office activity or a pending decision.' :
          !state.checkedAt ? 'Waiting for the next idle check.' :
            !state.candidates.length ? 'No eligible idle specialists.' : 'Time to reserve · checked every 10 seconds'}</p>
        {state.candidates.length > 0 && <ul aria-label="Time to reserve">
          {state.candidates.map(candidate => <li key={candidate.id}>
            <span>{candidate.name}</span><strong>{duration(candidate.remainingSeconds)}</strong>
          </li>)}
        </ul>}
      </div>}
    </> : <p className="settings-status">{!live ? 'Open Live mode to set an idle threshold.' :
      office.connected ? 'Idle cleanup is unavailable on this server.' : 'Connecting to the office…'}</p>}
  </section>
}
