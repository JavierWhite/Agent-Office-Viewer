import { useEffect, useRef, useState } from 'react'
import { snapshotLimits, type NativeSource, type Range, type SessionHistory } from '../types/feed'
import { Icon } from './Icon'

interface Props {
  range: Range
  windowLabel: string
  sources: NativeSource[]
  time: (value?: number) => string
}

// This view never feeds the runtime tree. Only a click can start a scan.
export function SessionSnapshot({ range, windowLabel, sources, time }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef<AbortController | undefined>(undefined)
  const [snapshot, setSnapshot] = useState<SessionHistory>()
  const [opened, setOpened] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => () => request.current?.abort(), [])

  async function capture() {
    if (!sources.length || request.current) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ range, sources: sources.join(',') })
      const response = await fetch('/api/office/history?' + params, {
        headers: { 'X-Agent-Office': '1' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      })
      if (response.status === 409) {
        if (!controller.signal.aborted) setError('Another snapshot is in progress. Try again shortly.')
        return
      }
      if (!response.ok) throw new Error()
      const result: SessionHistory = await response.json()
      if (result.range !== range || !Array.isArray(result.sources) || !Array.isArray(result.agents) ||
          !Number.isFinite(result.capturedAt)) throw new Error()
      if (!controller.signal.aborted) setSnapshot(result)
    } catch {
      if (!controller.signal.aborted) setError('Unable to read session history. Check the local server and retry.')
    } finally {
      if (request.current === controller) {
        request.current = undefined
        setLoading(false)
      }
    }
  }
  const agents = opened ? snapshot?.agents ?? [] : []
  const needle = query.trim().toLowerCase()
  const visible = agents.filter(a => [a.name, a.id, a.harness, a.model, a.runtimeStatus, a.runtimeTask]
    .join(' ').toLowerCase().includes(needle))
  visible.sort((a, b) => Number(b.runtimeStatus === 'running') - Number(a.runtimeStatus === 'running') ||
    (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const running = agents.filter(a => a.runtimeStatus === 'running').length
  return <>
    <button type="button" className="hr-link wf-scan" aria-haspopup="dialog" disabled={!sources.length}
      title={sources.length ? 'Read a larger sample once' : 'Enable a coding tool in Settings to inspect history'}
      onClick={() => {
        dialog.current?.showModal()
        setOpened(true)
        if (!snapshot) void capture()
      }}>
      <Icon name="history" size={15} /> Deeper history
    </button>
    <dialog className="panel wf-snapshot" ref={dialog} aria-label="Session snapshot"
      onClose={() => {
        request.current?.abort()
        request.current = undefined
        setLoading(false)
        setOpened(false)
      }}>
      <div className="panel-head">
        <h2>Session snapshot</h2>
        <button type="button" className="icon-btn" aria-label="Close session snapshot" onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
      </div>
      <div className="wf-snapshot-info">
        <strong>{windowLabel} · {snapshot ? 'Captured ' + time(snapshot.capturedAt) : 'One-time sample'}</strong>
        <p>Frozen at capture. Refresh here to check again. Live totals stay separate.</p>
        {sources.map(name => {
          const sample = snapshot?.sources.find(source => source.name === name)
          return <p key={name}><b>{name}</b> · {sample ? sample.count + ' observed' : 'Up to ' + snapshotLimits[name]}
            {sample?.coverage && ' · ' + sample.coverage}{sample?.note && ' · ' + sample.note}</p>
        })}
        <div role="status">
          {loading && <p>Reading local session history…</p>}
          {snapshot && <strong>{agents.length} observed · {running} running at capture</strong>}
        </div>
        {error && <p role="alert" data-state="failed">{error}{snapshot && ' Showing the previous snapshot.'}</p>}
      </div>
      <div className="wf-tools">
        {snapshot && <input type="search" aria-label="Search session snapshot" value={query}
          placeholder="Find name, tool, ID or status" onChange={event => setQuery(event.target.value)} />}
        <button type="button" className="control" disabled={loading} onClick={() => void capture()}>
          {error ? 'Retry snapshot' : 'Refresh snapshot'}
        </button>
      </div>
      {opened && snapshot && <div className="wf-list" tabIndex={0} role="region" aria-label="Captured sessions">
        {visible.map(a => <div key={a.id} className="wf-row">
          <div><strong>{a.name}</strong><small>{a.harness} · {a.id}</small>
            <small>{a.model === 'Unknown' ? 'Model unavailable' : a.model} · {a.modelType === 'unknown' ? 'Deployment unknown' : a.modelType}</small>
          </div>
          <div className="wf-task">{a.runtimeTask ?? 'Task unavailable'}
            {a.parentAgentId && <small>Parent · {a.parentAgentId}</small>}
          </div>
          <div className="wf-time"><strong data-state={a.runtimeStatus}>{a.runtimeStatus ?? 'unknown'}</strong>
            <small>{time(a.updatedAt)}</small></div>
        </div>)}
        {!visible.length && <p className="hr-message">{needle ? 'No matching records.'
          : snapshot.sources.every(source => source.note === 'Not found' || source.note === 'Could not read source')
            ? 'No readable session sources. Check Integrations in Settings.'
            : 'No sessions observed in this window.'}</p>}
      </div>}
    </dialog>
  </>
}
