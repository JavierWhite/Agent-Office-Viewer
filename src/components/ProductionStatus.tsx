import { useEffect, useState } from 'react'
import type { ProductionStatus as Snapshot } from '../types/production'
import { Icon } from './Icon'

const names = {
  manifest: 'Asset manifest', lint: 'Lint', types: 'Types', tests: 'Project tests',
  continuity: 'Wardrobe continuity', build: 'Web build', browser: 'Browser QA',
}

export function ProductionStatus({ zone }: { zone: string }) {
  const [snapshot, update] = useState<Snapshot>()
  const [errors, fail] = useState(0)
  useEffect(() => {
    const stop = new AbortController()
    let timer = 0
    async function refresh() {
      try {
        const res = await fetch('/api/production', {
          headers: { 'X-Agent-Office': '1' },
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(4500)]),
        })
        if (!res.ok) throw Error()
        const data: Snapshot = await res.json()
        if (data.source !== 'local') throw Error()
        if (!stop.signal.aborted) { update(data); fail(0) }
      } catch {
        if (!stop.signal.aborted) { update(undefined); fail(n => n + 1) }
      }
      if (!stop.signal.aborted) timer = window.setTimeout(refresh, 5000)
    }
    void refresh()
    return () => { stop.abort(); clearTimeout(timer) }
  }, [])
  const run = snapshot?.run
  const time = (ms: number) => new Date(ms).toLocaleString(undefined, {
    timeZone: zone || undefined, month:'short', day:'numeric', hour:'numeric',minute:'2-digit',second:'2-digit',
  })
  const state = errors > 2 ? 'Unavailable' : errors ? 'Reconnecting…' : !snapshot ? 'Connecting…'
    : run?.state ?? 'No local run reported'
  return <details className="panel hr-production">
    <summary>
      <strong><Icon name="briefcase" size={18} />Character pipeline</strong>
      <span role="status" data-state={run?.state}>{state}</span>
      <span className="hr-muted">{run ? run.revision.slice(0, 8) + ' · ' + time(run.updatedAt) : 'Local checks'}</span>
    </summary>
    <div>
      {run && <>
        <p>Run <code>{run.id}</code> · Local runner</p>
        <ol>{run.steps.map(step => {
          const status = run.state === 'stale' && step.state === 'running' ? 'stale' : step.state
          return <li key={step.name}><span>{names[step.name]}</span>
            <strong data-state={status}>{status}</strong><time>{time(step.updatedAt)}</time></li>
        })}</ol>
      </>}
      <p className="hr-muted">{snapshot?.pr ? 'PR #' + snapshot.pr.number + ' · ' + snapshot.pr.state
        : 'Pull request and hosted CI unavailable. Release requires independent approval.'}</p>
    </div>
  </details>
}
