import { useEffect, useState } from 'react'
import { systemInterval, type SystemReport, type SystemSample } from '../types/systemReport'
import type { OfficeSession } from '../types/sessionOptions'
import { Icon } from './Icon'
import './systemUsage.css'

function percent(value: number | null) {
  return value == null ? '—' : value.toFixed(1) + '%'
}

function Trace({ samples, metric, title, detail }: {
  samples: SystemSample[]
  metric: 'cpu' | 'gpu' | 'memory'
  title: string
  detail: string
}) {
  const values = samples.map(s => s[metric]).filter(n => n != null)
  const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
  const current = samples.at(-1)?.[metric] ?? null
  const end = samples.at(-1)!.at
  return <div className="system-trace">
    <div><strong>{title}</strong><b>{percent(current)}</b></div>
    <small>{current == null ? (metric === 'cpu' && samples.length === 1 ? 'Waiting for next sample' : 'Counter unavailable') : detail}</small>
    <svg viewBox="0 0 300 50" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 1H300M0 25H300M0 49H300" stroke="var(--line)" />
      {samples.map(s => {
        const v = s[metric]
        const y = v == null ? 0 : Math.max(1, v * .49)
        return v == null ? null : <rect key={s.at} x={296 - (end - s.at) / 1000} y={50 - y} width={4} height={y} />
      })}
    </svg>
    <small>Average {percent(mean)} · Peak {percent(values.length ? Math.max(...values) : null)}</small>
  </div>
}

function Report({ session, zone }: { session: OfficeSession; zone: string }) {
  const [report, display] = useState<SystemReport>()
  const [failed, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    let timer = 0
    async function read() {
      let delay = systemInterval
      try {
        const res = await fetch('/api/system', {
          headers: { 'X-Agent-Office': '1' }, cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]),
        })
        if (!res.ok) throw Error()
        const info: SystemReport = await res.json()
        if (controller.signal.aborted) return
        if (info.started !== session.started || info.revision !== session.revision) throw Error()
        display(info)
        fail(false)
        if (!info.samples.length) delay = 1500
      } catch {
        if (controller.signal.aborted) return
        display(undefined)
        fail(true)
      }
      timer = window.setTimeout(read, delay)
    }
    void read()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [session.started, session.revision])
  const last = report?.samples.at(-1)
  if (failed || (last && Date.now() - last.at > 3 * systemInterval))
    return <p role="status">Current readings unavailable. Retrying…</p>
  if (!report || !last) return <p role="status">Waiting for the first system sample…</p>
  const { samples } = report
  return <>
    <div className="system-traces">
      <Trace samples={samples} metric="cpu" title="CPU" detail="All processors" />
      <Trace samples={samples} metric="memory" title="Memory" detail={report.memoryGiB + ' GiB installed'} />
      <Trace samples={samples} metric="gpu" title="GPU" detail="Busiest Windows GPU engine" />
    </div>
    <footer>Whole computer · Every 5 s · {samples.length} {samples.length === 1 ? 'sample' : 'samples'} · Last 5 min
      <time dateTime={new Date(last.at).toISOString()}>Updated {new Date(last.at).toLocaleTimeString(undefined, {
        timeZone: zone || undefined, timeZoneName: 'short',
      })}</time>
    </footer>
  </>
}

export function SystemUsage({ session, configure, connected, zone }: {
  session: OfficeSession | null; configure: () => void; connected: boolean; zone: string
}) {
  return <section className="system-usage" aria-label="System usage">
    <header>
      <h3><Icon name="chip" /> System usage</h3>
      {session && <button className="hr-link" type="button" onClick={configure} aria-haspopup="dialog">
        {session.system ? 'Session options' : 'Off · Review permission'} <Icon name="right" size={14} />
      </button>}
    </header>
    {session?.system && (connected
      ? <Report key={session.started + ':' + session.revision} session={session} zone={zone} />
      : <p role="status">Reconnecting to Agent Office…</p>)}
  </section>
}
