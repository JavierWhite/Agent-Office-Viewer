import { useEffect, useState } from 'react'
import { member } from '../data/crew'
import type { AtlasController } from '../hooks/useAtlas'
import type { LocalPhase, Mission } from '../types/atlas'
import './localRunStatus.css'

const labels: Record<LocalPhase, string> = {
  starting: 'Starting', loading: 'Loading model', generating: 'Generating', cleanup: 'Cleanup',
}

function elapsed(start: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - start) / 1000))
  return seconds < 60 ? seconds + 's' : Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's'
}

export function LocalRunStatus({ office, mission, compact = false, onRetried }: {
  office: AtlasController
  mission: Mission
  compact?: boolean
  onRetried?: () => void
}) {
  const [now, tick] = useState(Date.now)
  const [error, fail] = useState('')
  const runs = office.localRuns?.filter(run => run.missionId === mission.id) ?? []
  const active = office.connected && mission.status === 'running' && runs.length > 0
  useEffect(() => {
    if (!active) return
    tick(Date.now())
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  if (compact) {
    if (!office.connected) return <span>Reconnecting…</span>
    return <span>{active ? runs.map(run => labels[run.phase] + ' · ' + elapsed(run.started, now)).join(' / ')
      : mission.events.findLast(event => event.kind === 'start')?.text}</span>
  }
  if (active) return <section aria-label="Local run progress" className="local-runs">
    {runs.map(run => <div key={run.agentId}>
      <strong>{member(run.agentId)?.name ?? run.harness} · {labels[run.phase]}</strong>
      <span>{elapsed(run.phaseStarted, now)} in phase · {elapsed(run.started, now)} elapsed</span>
      <small>{run.harness} · {run.model} · Local</small>
    </div>)}
  </section>
  if (mission.status !== 'failed' || office.retryableTask !== mission.id || !office.connected) return null
  return <section className="local-runs">
    <p>Start this text task over locally. The original report stays in history. Available for 10 minutes after failure.</p>
    <button type="button" className="control" disabled={office.sending} onClick={async () => {
      const problem = await office.submit({ retryLocal: mission.id })
      fail(problem ?? '')
      if (!problem) onRetried?.()
    }}>Retry locally</button>
    {error && <p role="alert">{error}</p>}
  </section>
}
