import { useState } from 'react'
import type { useAgents } from '../hooks/useAgents'
import { nativeSource, ranges } from '../types/feed'
import { runtimeStatuses } from '../types/agent'
import type { RuntimeRow } from '../engine/workflow'
import { defaults } from '../data/crew'
import { Icon } from './Icon'
import { Portrait } from './Portrait'
import { SessionSnapshot } from './SessionSnapshot'
import './liveAgentStatus.css'

export type Workflow = ReturnType<typeof useAgents>['workflow']
const views = ['Runtime agents', 'Characters', 'Status history'] as const
const icons = ['teams','group','history'] as const
const priority = ['running','starting','waiting','queued','failed','stale','unknown','cancelled','completed']
const title = (name:string) => name.charAt(0).toUpperCase()+name.slice(1)

export function LiveAgentStatus({ workflow, zone, expanded=false }: {
  workflow: Workflow
  zone: string
  expanded?: boolean
}) {
  const {registry, runtime, atlas, sources, range} = workflow
  const selected = workflow.enabled.filter(nativeSource)
  const observed = sources.reduce((total, source) => total + source.count, 0)
  const windowLabel = range === 'realtime' ? 'Last 2 minutes' : ranges[range]
  const [tab,show] = useState<number>(0)
  const [filter,choose] = useState('')
  const [query,search] = useState('')
  const [open,reveal] = useState(expanded)
  const [folded,fold] = useState<Set<string>>(new Set())
  const [all,expand] = useState(false)
  const format = new Intl.DateTimeFormat(undefined,{timeZone:zone || undefined,
    month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})
  const time = (value?:number) => value && Math.abs(value)<=8.64e15 ? format.format(value) : 'No timestamp'
  const rows = [...(atlas?.rows ?? []),...(runtime?.rows ?? [])]
  const byId = new Map(rows.map(r=>[r.id,r]))
  const agents = [...byId.values()].sort((a,b)=>priority.indexOf(a.status)-priority.indexOf(b.status)
    || b.descendants-a.descendants || (b.updatedAt ?? 0)-(a.updatedAt ?? 0))
  const branches = new Map<string, RuntimeRow[]>()
  for (const row of agents) {
    if (!row.parentAgentId) continue
    const branch = branches.get(row.parentAgentId)
    if (branch) branch.push(row)
    else branches.set(row.parentAgentId, [row])
  }
  const totals = tab===1 ? registry.totals : Object.fromEntries(runtimeStatuses.map(status=>
    [status,agents.filter(a=>a.status===status).length]))
  const history = [
    ...registry.history.map(h=>({...h,source:'Character'})),
    ...(runtime?.history ?? []).map(h=>({...h,source:'Session'})),
    ...(atlas?.history ?? []).map(h=>({...h,source:'Atlas'})),
  ].sort((a,b)=>b.at-a.at)
  const matches = (...values:string[]) => values.join(' ').toLowerCase().includes(query.toLowerCase().trim())
  const visible = (status:string)=>!filter || (filter==='registered' ? status!=='archived' : filter===status)
  const chars = registry.rows.filter(r=>visible(r.status) && matches(r.name,r.owner,r.id,r.status))
  const changes = history.filter(h=>matches(h.name,h.id,h.status,h.source))
  const filtering = !!(query.trim() || filter)
  const roots = agents.filter(r=>filtering ? visible(r.status) && matches(r.id,r.name,r.harness,r.model ?? '',r.task,r.status)
    : !r.parentAgentId || !byId.has(r.parentAgentId))
  const ready = tab===1 ? !!registry.at : !!(runtime || atlas)
  const unavailable = !!(registry.error && tab===1) || tab===0 && (runtime?.connected===false || atlas?.connected===false)
  const pathLabel = (path:string) => path.split('/').map((segment,i)=>(
    <span key={i}>{i ? <>/<wbr/></> : null}{segment}</span>
  ))
  function toggle(id:string) {
    const next = new Set(folded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    fold(next)
  }
  function node(row:RuntimeRow) {
    const children = branches.get(row.id) ?? []
    const shown = all !== folded.has(row.id)
    const parent = row.parentAgentId && byId.get(row.parentAgentId)
    return <li key={row.id}>
      <div className="wf-row">
        <div className="wf-name">
          {children.length && !filtering ? <button type="button" aria-label={(shown?'Collapse ':'Expand ')+row.name}
            aria-expanded={shown} onClick={()=>toggle(row.id)}><Icon name={shown?'down':'right'} size={17}/></button>
            : <span className="wf-end" />}
          <div><strong>{row.name}</strong><small>{row.harness}{row.model && ' · ' + row.model} · {row.id}</small></div>
        </div>
        <div className="wf-task">{row.task}
          {row.parentAgentId && <small>Started by {parent ? parent.name : 'unobserved parent'} · {row.parentAgentId}</small>}
          {!!children.length && <small>{row.direct} direct · {row.activeDirect} active direct · {row.descendants} descendants</small>}
        </div>
        <div className="wf-time"><strong data-state={row.status}>{title(row.status)}</strong>{row.missingSince !== undefined && <small>Missing from latest snapshot</small>}<small>{time(row.updatedAt)}</small></div>
      </div>
      {shown && !filtering && !!children.length && <ul>{children.map(node)}</ul>}
    </li>
  }
  return (
    <section className="panel wf" aria-label="Live workflow">
      <div className="wf-head">
        <div role="group" aria-label="Workflow view" className="wf-tabs">
          {views.map((name,i)=><button type="button" key={name} aria-pressed={tab===i}
            onClick={()=>{show(i);choose('');search('');reveal(true)}}>
            <Icon name={icons[i]} size={17}/>{name}
            {i!==2 && <b>{i===0 ? runtime || atlas ? agents.length : '–' : registry.at ? registry.totals.registered : '–'}</b>}
          </button>)}
        </div>
        <button type="button" className="hr-link" aria-expanded={open} onClick={()=>reveal(!open)}>
          {open?'Hide details':'Show details'}<Icon name={open?'down':'right'} size={15}/>
        </button>
      </div>
      {tab!==2 && ready && <div className={'wf-counts '+(tab===1?'wf-cast':'')} role="group" aria-label={views[tab]+' totals'}>
        {Object.entries(totals).map(([state,count])=>
          <button type="button" key={state} aria-pressed={filter===state} data-state={state}
            onClick={()=>{ choose(filter===state?'':state);reveal(true) }}>
            <strong>{count}</strong>{title(state)}
          </button>)}
      </div>}
      <div className="wf-meta">
        {tab===0 ? <>
          <span>Atlas stream · {atlas ? atlas.connected ? time(atlas.at)
            : atlas.at ? 'Reconnecting · Last seen ' + time(atlas.at) : 'Reconnecting' : 'Connecting…'}</span>
          <span>Local sessions · {windowLabel} · {runtime ? runtime.connected
            ? observed + (range === 'realtime' ? ' seats in sample' : ' observed') + ' · ' + time(runtime.at)
            : runtime.at ? 'Reconnecting · Last seen ' + time(runtime.at) : 'Reconnecting' : 'Connecting…'}
            {sources.some(s=>s.coverage || s.note) && ' · Partial results'}
          </span>
          <SessionSnapshot key={range + selected.join()} range={range} windowLabel={windowLabel}
            sources={selected} time={time} />
        </> : tab===1 ? <>
          <span>Cast manifest · {registry.at ? time(registry.at) : 'Waiting for registry'}</span>
          <span>{registry.error ? 'Reconnecting · totals may be stale' : registry.at ? registry.rows.length+' records checked · archived excluded from registered' : 'Loading…'}</span>
        </> : <span>Changes observed in this tab · latest 500 per source · {zone || 'local time'}</span>}
        {unavailable && <span role="status" data-state="failed">Source unavailable · retrying</span>}
      </div>
      {open && <div className="wf-body">
        <div className="wf-tools">
          <input type="search" value={query} onChange={e=>search(e.target.value)}
            aria-label={'Search '+views[tab]} placeholder={tab===0?'Find name, model, ID or task':tab===1?'Find name, ID or art owner':'Find name, ID or status'}/>
          {filter && <button type="button" className="hr-link" onClick={()=>choose('')}>Clear {filter} filter</button>}
          {tab===0 && !filtering && <button type="button" className="hr-link" onClick={()=>{expand(!all);fold(new Set())}}>
            {all?'Collapse all':'Expand all'}</button>}
          {tab===0 && <details><summary>Sources</summary>
            <p>Atlas · confirmed actions in the current mission snapshots. Local adapters · {windowLabel}.</p>
            {sources.map(s=><p key={s.name}>{s.name} · {s.count} in office feed
              {s.coverage && ' · '+s.coverage}{s.note && ' · '+s.note}</p>)}
            <p>Atlas replaces its tree at each update. Missing local sessions stay for six seconds of connected polling. Active direct includes starting, running and waiting.</p>
          </details>}
        </div>
        <div key={tab} className="wf-list" tabIndex={0} role="region" aria-label={views[tab]}>
          {tab===0 ? <ul>{roots.map(node)}</ul> : tab===1 ? chars.map(row=>{
            const agent = defaults.find(a=>a.id===row.id)
            return <details key={row.id} className="wf-person">
              <summary className="wf-row">
                <span className="wf-name"><Icon name="right" size={15}/>{agent && <Portrait agent={agent} size={36}/>}
                  <span><strong>{row.name}</strong><small>{row.id}</small></span></span>
                <span className="wf-task">{row.owner}<small>Art owner{row.candidate?' · Pilot candidate':''}</small></span>
                <span className="wf-time"><strong data-state={row.status}>{title(row.status)}</strong><small>{time(row.updatedAt)}</small></span>
              </summary>
              <dl>
                <dt>Source portrait</dt><dd>{pathLabel(row.portrait)}{row.slot!=null && ' · slot '+row.slot}</dd>
                <dt>Blender file</dt><dd>{pathLabel(row.blend)}</dd>
                <dt>Web export</dt><dd>{pathLabel(row.glb)}</dd>
              </dl>
            </details>
          }) : changes.map((h,i)=><div key={h.id+'-'+h.at+'-'+i} className="wf-row">
            <div><strong>{h.name}</strong><small>{h.source} · {h.id}{h.task && ' · '+h.task}</small></div>
            <div className="wf-task">{h.previous ? title(h.previous) : 'First observed'} → <strong data-state={h.status}>{title(h.status)}</strong></div>
            <small className="wf-time">{time(h.at)}</small>
          </div>)}
          {!(tab===0 ? roots : tab===1 ? chars : changes).length &&
            <p className="hr-message">{filtering?'No matching records.':unavailable?'No verified data available.':!ready?'Connecting…':
              tab===0?'No runtime agents observed.':tab===1?'No private art registry loaded.':'No changes observed.'}</p>}
        </div>
      </div>}
    </section>
  )
}
