import { useState } from 'react'
import { Link } from 'react-router-dom'
import { keyOf, price, remaining, total, type Rates } from '../engine/usage'
import { useUsage } from '../hooks/useUsage'
import { ranges } from '../types/feed'
import { periods, type ModelUsage as Row, type Period } from '../types/usage'
import { Icon } from './Icon'
import { ModelRates } from './ModelRates'
import './modelUsage.css'

const key = 'office.modelRates.v1'
const count = (n: number) => n.toLocaleString('en-US')
const dollars = (n: number) => n > 0 && n < .0001 ? '<$0.0001'
  : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1 ? 4 : 2 })
function loadRates(): Record<string, Rates> {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}')
    if (data && typeof data === 'object' && !Array.isArray(data) &&
      Object.values(data).every(r => r && typeof r === 'object' &&
        Object.values(r).every(n => typeof n === 'number' && n >= 0 && n <= 1e12))) return data
  } catch { /* No saved rates in this browser. */ }
  return {}
}
function windowName(minutes: number) {
  if (minutes === 10080) return 'Weekly'
  if (minutes % 1440 === 0) return minutes / 1440 + '-day'
  return minutes % 60 === 0 ? minutes / 60 + '-hour' : minutes + '-minute'
}
function budgetText(row: Row, rates?: Rates) {
  const { usd, tokens } = remaining(row, rates)
  return [
    tokens !== undefined && count(Math.abs(tokens)) + ' tokens ' + (tokens < 0 ? 'over' : 'left'),
    usd !== undefined ? dollars(Math.abs(usd)) + (usd < 0 ? ' over' : ' left')
      : rates?.budget !== undefined ? 'Prices needed' : '',
  ].filter(Boolean).join(' · ')
}

export function ModelUsage({ live, zone, compact = false }: { live: boolean; zone: string; compact?: boolean }) {
  const { report, failed, refresh } = useUsage(live)
  const [period, setPeriod] = useState<Period>('day')
  const [rates, setRates] = useState(loadRates)
  const [edit, setEdit] = useState<Row>()
  const [error, setError] = useState(false)
  const title = <h2><Icon name="chip" size={21} />AI usage</h2>
  if (!live || !report || failed) return (
    <section className="panel usage">
      <div className="panel-head">{title}</div>
      <p className="usage-state" role="status">
        {!live ? 'Switch to Live mode to see account limits and usage.' : failed
          ? 'Usage unavailable. Check the local Agent Office server.' : 'Reading local usage records…'}
        {live && failed && <button type="button" className="control" onClick={refresh}>Retry</button>}
      </p>
    </section>
  )
  const rows = report.periods[period]
  const stamp = (time: number) => new Date(time).toLocaleString(undefined, {
    timeZone: zone || undefined, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })
  const prices = rows.map(r => price(r, rates[keyOf(r)]))
  const known = prices.some(p => p.amount !== undefined)
  const partial = prices.some(p => !p.complete)
  const est = prices.some(p => p.estimated)
  const sum = (fn: (r: Row) => number) => rows.reduce((n, r) => n + fn(r), 0)
  const tokens = sum(total), inputs = sum(r => r.input), cached = sum(r => r.cached)
  const limits = report.allowances.filter(l => l.reset > report.at)
  const monthly = new Map(report.periods.month.map(row => [keyOf(row), row]))
  const usd = prices.reduce((n,p) => n + (p.amount ?? 0), 0)
  return (
    <section className={'panel usage' + (compact ? ' usage-compact' : '')} aria-label="AI usage and allowances">
      <div className="panel-head">
        {title}
        {compact ? <Link to="/stats">24h · View models <Icon name="right" size={15} /></Link> :
          <div role="group" className="usage-tabs" aria-label="Usage period">
            {(Object.keys(periods) as Period[]).map(k => <button type="button" key={k} aria-pressed={period === k}
              aria-label={ranges[k]} onClick={() => setPeriod(k)}>{({hour:'1h',day:'24h',week:'7d',month:'30d'})[k]}</button>)}
          </div>}
      </div>
      <div className="usage-pools">
        {limits.map(l => {
          const stale = report.at - l.at > 3600000
          return (
            <div className="usage-pool" key={l.pool + l.minutes}>
              <strong>{l.pool}{l.plan && ' · ' + l.plan} <span>{windowName(l.minutes)} · shared</span></strong>
              <div className="usage-track" aria-hidden="true"><i style={{ width: l.remaining + '%' }} /></div>
              <b>{stale && 'Last seen · '}{count(l.remaining)}% left{l.blocked && ' · Spend blocked'}</b>
              <small>{stale ? 'Stale · ' : ''}Resets {stamp(l.reset)}
                {l.credits !== undefined && ' · ' + count(l.credits) + ' extra credits'}
                {!compact && ' · Reported ' + stamp(l.at)}</small>
            </div>
          )
        })}
        {!limits.length && <p>{report.allowances.length ? 'The last allowance expired. Waiting for a new provider update.'
          : 'No current allowance in the connected sessions. You can set per-model budgets in Stats.'}</p>}
      </div>
      {rows.length ? <>
        <dl className="usage-totals">
          <div><dt>Tokens consumed</dt><dd>{count(tokens)}</dd><small>{count(sum(r => r.records))} usage records</small></div>
          <div><dt>Input tokens</dt><dd>{count(inputs)}</dd><small>{count(sum(r => r.output))} output</small></div>
          <div><dt>Cache hit rate</dt><dd>{inputs ? (cached * 100 / inputs).toFixed(1) + '%' : '—'}</dd><small>{count(cached)} reused</small></div>
          <div><dt>{est ? 'Estimated' : 'Reported'} cost</dt><dd>{known && (!partial || usd > 0) ? dollars(usd) : 'Unavailable'}</dd>
            <small>{!known ? 'No prices reported' : partial ? 'Partial · missing prices' : est ? 'Includes your rates' : 'USD · recorded'}</small>
          </div>
        </dl>
        {!compact && <div className="usage-models">
          <div className="usage-grid usage-head" aria-hidden="true">
            <span>Model / source</span><span>Tokens</span><span>Input</span><span>Output</span><span>Cost</span><span>30-day budget</span>
          </div>
          {rows.map((row, i) => {
            const id = keyOf(row), p = prices[i], budget = budgetText(monthly.get(id) ?? row, rates[id])
            return <div className="usage-grid usage-row" key={id}>
              <div><strong>{row.model}</strong><small>{row.harness}{row.local && ' · Local'} · {count(row.records)} {row.records === 1 ? 'record' : 'records'}</small>
                {row.desktop > 0 && row.harness !== 'Claude Desktop' && <small>{count(row.desktop)} tokens from the desktop app</small>}</div>
              <div><span>Tokens </span>{count(total(row))}<div className="usage-track" aria-hidden="true">
                <i style={{width: total(row) * 100 / tokens + '%'}} /></div></div>
              <div><span>Input </span>{count(row.input)}<small>{count(row.cached)} cached</small>
                {row.written > 0 && <small>{count(row.written)} written</small>}</div>
              <div><span>Output </span>{count(row.output)}
                {!!row.reasoning && <small>{count(row.reasoning)} reasoning</small>}</div>
              <div><span>Cost </span>{p.amount === undefined ? '—' : dollars(p.amount)}
                <small>{p.amount === undefined ? 'No rate' : !p.complete ? 'Partial' : p.estimated ? 'Estimate' : row.local ? 'Local API' : 'Reported'}</small></div>
              <div>{budget && <small>{budget}</small>}
                <button type="button" aria-label={'Budget and rates for ' + row.harness + ' ' + row.model}
                  onClick={() => { setEdit(row); setError(false) }}>
                  {budget || rates[id] ? 'Edit budget & rates' : 'Set budget & rates'}
                </button>
              </div>
            </div>
          })}
        </div>}
      </> : <p className="usage-state" role="status">No usage recorded in this period.</p>}
      {!compact && <div className="usage-note">
        <p>{ranges[period]} · Updated {stamp(report.at)} · Refreshes every 10 seconds.</p>
        <p>Provider limits are shared across models in that pool. Personal budgets use 30 days of local records.
          Cached tokens are included in input, reasoning in output. Costs exclude subscriptions and local hardware.</p>
        {report.notes.map(n => <p key={n}>{n}</p>)}
      </div>}
      {edit && <ModelRates row={edit} rates={rates[keyOf(edit)]} close={() => setEdit(undefined)}
        save={value => {
          const next = { ...rates }
          if (Object.keys(value).length) next[keyOf(edit)] = value
          else delete next[keyOf(edit)]
          try {
            localStorage.setItem(key, JSON.stringify(next))
            setRates(next)
          } catch { setError(true) }
          setEdit(undefined)
        }} />}
      {error && <p role="alert" className="usage-state">Unable to save prices. Check browser storage permissions.</p>}
    </section>
  )
}
