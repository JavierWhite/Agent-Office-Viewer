import { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { healthLabels, type Health } from '../engine/health'
import { serviceEndpoint } from '../engine/serviceEndpoint'
import { changeService, type useServices } from '../hooks/useServices'
import { maxScanTargets, maxServices, serviceInterval, type ServiceAction } from '../types/services'
import { servicePreview } from '../data/servicePreview'
import { ServiceDialogs, type ServiceDialog } from './ServiceDialogs'
import { Icon, type IconName } from './Icon'
import './serverRoom.css'

type Props = { view: ReturnType<typeof useServices>; zone: string; retry: () => void }
type Filter = 'all' | 'paused' | Health
const icons: Record<Health, IconName> = {
  alive: 'check', unreachable: 'alert', stopped: 'pause', terminated: 'close', stale: 'time', unknown: 'unknown',
}
const labels = { all: 'All', ...healthLabels, paused: 'Paused' }
const filters: Filter[] = ['all', 'alive', 'unreachable', 'unknown', 'stale', 'stopped', 'terminated', 'paused']

export function ServerRoom({ view, zone, retry }: Props) {
  const { search } = useLocation()
  const fixture = import.meta.env.DEV ? new URLSearchParams(search).get('preview') : null
  const example = useMemo(() => import.meta.env.DEV && fixture ? servicePreview(fixture) : undefined, [fixture])
  const { state, problem, rows } = example ?? view
  const [query, find] = useState('')
  const [filter, select] = useState<Filter>('all')
  const [selected, choose] = useState(new Map<string, number>())
  const [dialog, show] = useState<ServiceDialog>()
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const writable = !example && state === 'Live' && !busy
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone || undefined, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  })
  function stamp(at?: number) {
    if (!at) return 'Never'
    const value = new Date(at)
    return <time dateTime={value.toISOString()} title={value.toISOString()}>{date.format(value)}</time>
  }
  const matches = (f: Filter, row: typeof rows[number]) =>
    f === 'all' || (f === 'paused' ? row.service.paused : f === row.status)
  const visible = rows.filter(row => matches(filter, row) &&
    (row.service.name + ' ' + serviceEndpoint(row.service)).toLowerCase().includes(query.trim().toLowerCase()))
  const targets = visible.map(r => r.service).filter(s => selected.get(s.id) === s.version && !s.checking)
  const enabled = writable && targets.length > 0
  function open(next: ServiceDialog) {
    report('')
    show(next)
  }
  async function submit(action: ServiceAction) {
    if (!writable) return 'Wait for the live connection before making changes.'
    wait(true)
    const result = await changeService(action)
    if (!result) choose(new Map())
    wait(false)
    return result
  }
  const noMatch = !visible.length && !!rows.length
  return (
    <section className="server-room" aria-labelledby="servers-title">
      {example && <div className="sr-warning">Development preview · Fictional data · Monitoring disabled</div>}
      <div className="sr-heading">
        <div>
          <div className="sr-heading-line">
            <h2 className="display" id="servers-title">Server Room</h2>
            <span className={'sr-connection sr-' + state.toLowerCase()} role="status">
              <Icon name={state === 'Live' ? 'live' : 'time'} size={16} />
              {example ? state === 'Live' ? 'Preview only' : 'Preview · ' + state : state}
            </span>
          </div>
          <p>Local services · {serviceInterval / 1000}s interval · {date.resolvedOptions().timeZone.replaceAll('_', ' ')}</p>
        </div>
        <div className="sr-buttons">
          <button type="button" className="control" disabled={!enabled}
            onClick={() => open({ kind: 'scan', targets })}>
            <Icon name="search" size={16} /> Scan selected{targets.length > 0 && ' (' + targets.length + ')'}
          </button>
          <button type="button" className="control register" disabled={!writable || rows.length >= maxServices}
            onClick={() => open({ kind: 'add' })}><Icon name="plus" size={17} /> Add service</button>
        </div>
      </div>
      {state !== 'Live' && <div role="status" className="sr-warning">
        <span>{problem || (state === 'Demo' ? 'Switch to Live mode to manage services on this computer.'
          : state === 'Loading' ? 'Reading the local registry…'
          : state === 'Reconnecting' ? 'Reconnecting to the office. Previous checks are stale.'
          : 'The office is unavailable. Retrying automatically. Previous checks are stale.')}</span>
        {!example && (state === 'Reconnecting' || state === 'Unavailable') &&
          <button type="button" onClick={retry}>Retry now</button>}
      </div>}
      {error && <p role="alert" className="sr-warning">{error}</p>}
      {!!rows.length && <div className="sr-overview" role="group" aria-label="Filter services by health">
        {filters.map(f => {
          const count = rows.filter(r => matches(f, r)).length
          if (!count && filter !== f && (f === 'terminated' || f === 'stopped')) return null
          return <button type="button" key={f} aria-pressed={filter === f}
            onClick={() => { select(f); choose(new Map()) }}>
            {labels[f]} <b>{count}</b>
          </button>
        })}
      </div>}
      {!!rows.length && <div className="panel sr-list">
        <div className="sr-tools">
          <label><Icon name="search" size={17} />
            <input type="search" aria-label="Filter services" placeholder="Find name or endpoint"
              value={query} onChange={e => { find(e.target.value); choose(new Map()) }} />
          </label>
          <span>{targets.length ? targets.length + ' of ' + maxScanTargets + ' selected' :
            'Select up to ' + maxScanTargets + ' services for a one-time scan'}</span>
        </div>
        {noMatch ? <div className="sr-empty">
          <strong>No matching services</strong>
          <button type="button" className="control" onClick={() => { find(''); select('all') }}>Reset filters</button>
        </div> : <>
          <div className="sr-row sr-columns" aria-hidden="true">
            <span>Service / Endpoint</span><span>Health</span><span>Response</span>
            <span>Last check</span><span>Last success</span><span>State changed</span><span>Monitoring</span>
          </div>
          <ul aria-label="Registered services">
            {visible.map(({ service: s, status }) => {
              const checked = targets.some(t => t.id === s.id)
              return (
                <li className="sr-row" key={s.id}>
                  <label className="sr-name">
                    <input type="checkbox" aria-label={'Select ' + s.name} checked={checked}
                      disabled={!writable || s.checking || (!checked && targets.length >= maxScanTargets)}
                      onChange={() => {
                        const next = new Map(selected)
                        if (checked) next.delete(s.id)
                        else next.set(s.id, s.version)
                        choose(next)
                      }} />
                    <span><b>{s.name}</b> <small>{s.type.toUpperCase()}</small>
                      <code>{serviceEndpoint(s)}</code>
                    </span>
                  </label>
                  <div className="sr-result">
                    <strong className={'sr-' + status}><Icon name={icons[status]} size={15} />{healthLabels[status]}</strong>
                    <small>{s.checking ? 'Checking…' : status === 'stale' ? 'Last known ' + healthLabels[s.status]
                      : s.reason || (!s.checkedAt ? 'No checks yet' : '')}</small>
                  </div>
                  <div className="sr-metric"><span>Response</span>{s.latency == null ? '—' : s.latency + ' ms'}</div>
                  <div className="sr-metric"><span>Last check</span>{stamp(s.checkedAt)}</div>
                  <div className="sr-metric"><span>Last success</span>{stamp(s.lastSuccess)}</div>
                  <div className="sr-metric"><span>State changed</span>{stamp(s.changedAt)}</div>
                  <div className="sr-manage" role="group" aria-label={'Manage ' + s.name}>
                    <small>{s.paused ? 'Paused' : 'Monitoring'}</small>
                    <button type="button" disabled={!writable} onClick={async () => {
                      if (s.paused) open({ kind: 'start', service: s })
                      else report(await submit({ action: 'pause', id: s.id, version: s.version }) ?? '')
                    }}>{s.paused ? 'Start' : 'Pause'}</button>
                    <button type="button" disabled={!writable} onClick={() => open({ kind: 'edit', service: s })}>Edit</button>
                    <button type="button" disabled={!writable} onClick={() => open({ kind: 'delete', service: s })}>Remove</button>
                  </div>
                </li>
              )
            })}
          </ul>
        </>}
      </div>}
      {!rows.length && state === 'Live' && <div className="panel sr-empty">
        <Icon name="servers" size={37} />
        <h3>No registered services</h3>
        <p>Register a local HTTP, HTTPS or TCP endpoint. New monitors stay paused until you start a check.</p>
      </div>}
      {!!rows.length && <p className="sr-foot">Pause and Remove affect monitoring only. An unreachable endpoint does not confirm a process exit.</p>}
      {dialog && <ServiceDialogs dialog={dialog} close={() => show(undefined)} submit={submit} />}
    </section>
  )
}
