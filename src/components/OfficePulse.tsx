import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { officeFrames } from '../engine/frameStats'
import { runtimePulse } from '../engine/workflow'
import type { AtlasController } from '../hooks/useAtlas'
import type { useServices } from '../hooks/useServices'
import type { Agent } from '../types/agent'
import type { Workflow } from './LiveAgentStatus'
import { Icon } from './Icon'
import { MeetingRoom } from './MeetingRoom'
import './officePulse.css'

interface Props {
  agents: Agent[]
  office: AtlasController
  services: ReturnType<typeof useServices>
  workflow: Workflow
  live: boolean
  zone: string
}
const read = () => ({ now: Date.now(), frames: officeFrames.read(performance.now()) })
const ms = (n?: number) => n === undefined ? '—' : n + ' ms'

export function OfficePulse({ agents, office, services, workflow, live, zone }: Props) {
  const [{ now, frames }, refresh] = useState(read)
  const [room, enter] = useState(false)
  useEffect(() => {
    const update = () => { if (!document.hidden) refresh(read()) }
    const timer = window.setInterval(update, 1000)
    document.addEventListener('visibilitychange', update)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  const {runtime, atlas} = workflow
  const pulse = runtimePulse(runtime, atlas, now)
  const seats = live ? agents.filter(a => a.id.startsWith('office:')) : agents
  const activity = !live ? 'Demo' : !pulse.ready ? 'Waiting for data' :
    pulse.running.length + ' running · ' + pulse.pending.length + ' pending'
  const models = new Set(pulse.running.map(r => r.model).filter(Boolean))
  const partial = !pulse.office || !pulse.native || workflow.sources.some(s => s.note || s.coverage)
  const timing = (at?: number) => at ? new Date(at).toLocaleTimeString(undefined, { timeZone: zone || undefined }) : '—'
  const healthy = services.rows.filter(r => r.status === 'alive').length
  const mission = live && office.missions[0]

  return <section className="office-pulse" aria-label="Office overview">
    <details>
      <summary>
        <span><Icon name="live" size={16} />{activity}</span>
        {live && pulse.ready && partial && <span className="pulse-warning">Partial data</span>}
        {live && pulse.running.length > 0 && <span className="pulse-model">{[...models].join(' · ') || 'Model unknown'}</span>}
        <span className="pulse-speed">{frames.paused ? 'Paused' : frames.fps !== undefined ? frames.fps + ' fps' : 'Sampling'}</span>
        <span className="pulse-caption">System &amp; activity <Icon name="down" size={15}/></span>
      </summary>
      <div className="pulse-body">
        <div><h3>Runtime</h3>
          <p>{live && !office.connected ? 'Office seats unverified' : seats.length + (live ? ' office seats' : ' demo seats')}</p>
          {live ? <>
            <p>Sessions · {pulse.native ? 'Updated' : 'Stale or unavailable'} {timing(runtime?.at)}</p>
            <p>Atlas · {pulse.office ? 'Connected' : 'Reconnecting'} · Snapshot {timing(atlas?.at)}</p>
            <Link to="/hierarchy">Runtime agents →</Link>
          </> : <p>Live connections are off.</p>}
        </div>
        <div><h3>System</h3>
          <p>{navigator.hardwareConcurrency || 'Unknown'} browser CPU threads</p>
          {live && <>
            <p>{office.connected && office.installedModels ? office.installedModels.length : 'Unknown'} local models listed</p>
            <Link to="/servers">{services.state !== 'Live' ? 'Services · ' + services.state : services.rows.length ? healthy + '/' + services.rows.length + ' services alive' : 'No services registered'} →</Link>
          </>}
        </div>
        <div><h3>{frames.mode || 'Office'} renderer</h3>
          <p>First frame {ms(frames.firstMs)} · Agent {ms(frames.agentMs)}</p>
          {frames.switchMs !== undefined && <p>Switch to first frame {ms(frames.switchMs)}</p>}
          <p>First agent since page start {ms(frames.navigationMs)}</p>
          <p>Frame p95 {ms(frames.p95)} · {frames.frames} intervals</p>
        </div>
        {live && <div className="pulse-runs">
          <h3>Observed activity</h3>
          {[...pulse.running, ...pulse.pending].map(r => <p key={r.id}>
            <strong>{r.name}</strong> · {r.status} · {r.harness} · {r.model || 'Model unconfirmed'} · {r.task}
          </p>)}
          {!pulse.running.length && !pulse.pending.length && <p>{pulse.ready ? 'No active work in the latest sample.' : 'Waiting for a current sample.'}</p>}
          <small>Counts use confirmed IDs in the current sources. Pending includes queued, starting and waiting. Office models reflect routing. External models come from session reports.</small>
        </div>}
        <small>First frame and agent measure time from renderer startup. Switch time starts at the button click and includes loading. Page time includes navigation and keeps the first office draw. Frame intervals cover up to five seconds of foreground playback.</small>
      </div>
    </details>
    <button type="button" className="meeting-entry" onClick={() => enter(true)}>
      <Icon name="group" size={16}/>Meeting room{mission && office.connected && <span>{mission.status === 'running' ? 'In session' : 'Debrief'}</span>}
    </button>
    {room && <MeetingRoom members={seats} missions={live ? office.missions : []}
      live={live} connected={office.connected} zone={zone} close={() => enter(false)} />}
  </section>
}
