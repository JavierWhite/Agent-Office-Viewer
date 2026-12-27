import { useEffect, useRef, useState } from 'react'
import { debrief, outcomes } from '../engine/debrief'
import type { Agent } from '../types/agent'
import type { Mission } from '../types/atlas'
import { Portrait } from './Portrait'
import { Icon } from './Icon'

interface Props {
  members: Agent[]
  missions: Mission[]
  live: boolean
  connected: boolean
  zone: string
  close: () => void
}

export function MeetingRoom({ members, missions, live, connected, zone, close }: Props) {
  const room = useRef<HTMLDialogElement>(null)
  const [chosen, choose] = useState('')
  const meeting = missions.find(m => m.id === chosen) ?? missions[0]
  const [speaker, pick] = useState('')
  const [playing, play] = useState(() => !!meeting && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const agenda = debrief(members, meeting)
  const active = agenda.find(item => item.agent.id === speaker) ?? agenda[0]
  const participants = agenda.filter(t => t.engaged)
  const index = participants.indexOf(active)
  const next = participants[(index + 1) % participants.length]?.agent.id
  const running = playing && !!meeting && connected && participants.length > 1

  useEffect(() => {
    const el = room.current!
    el.showModal()
    return () => el.close()
  }, [])
  useEffect(() => {
    if (!running) return
    const timer = window.setTimeout(() => pick(next), 10000)
    return () => window.clearTimeout(timer)
  }, [running, next, meeting?.id])

  return <dialog ref={room} className="meeting-room" aria-labelledby="meeting-title" onCancel={close}>
    <header>
      <div><h2 id="meeting-title">Meeting room</h2>
        <p>{!live ? 'Demo seating' : !connected ? 'Reconnecting · last known agenda' : 'Atlas debrief · Office events'}</p>
      </div>
      <button type="button" aria-label="Close meeting room" className="icon-btn" onClick={close}><Icon name="close" /></button>
    </header>
    {!!missions.length && <label>Agenda
      <select value={meeting?.id} onChange={e => { choose(e.target.value); pick('') }}>
        {missions.map(m => <option value={m.id} key={m.id}>{outcomes[m.status]} · {m.title}</option>)}
      </select>
    </label>}
    <div className="meeting-stage" role="group" aria-label="Debrief seats">
      <svg aria-hidden="true" viewBox="0 0 360 168" fill="none" shapeRendering="crispEdges">
        <defs>
          <pattern id="building-lights" width="11" height="9" patternUnits="userSpaceOnUse">
            <rect width="11" height="9" fill="#272640"/><path fill="#d38f76" d="M2 2h3v3H2z"/><path fill="#658da8" d="M7 2h2v3H7z" />
          </pattern>
        </defs>
        <path fill="#605887" d="M0 0h360v76H0z"/><path fill="#db927d" d="M0 41h360v34H0z"/>
        <circle cx="294" cy="30" r="13" fill="#ffdc9b"/>
        <path fill="url(#building-lights)" d="M0 16h20v22h16V25h12v22h26V32h22v8h13V13h21v22h107v6h23V18h12v33h24V39h26V18h20v15h18v44H0z"/>
        <path stroke="#161628" strokeWidth="5" d="M0 0h360M0 74h360M6 0v74M76 0v74M126 0v74M234 0v74M284 0v74M354 0v74"/>
        <path fill="#403653" d="M0 77h360v91H0z"/>
        {[10,50,90,130,170,190,230,270,310,350].map(x => <path stroke="#302943" key={x} d={'M'+x+' 77l'+(x-180)*.7+' 91'}/>)}
        <path stroke="#302943" d="M0 94h360M0 121h360M0 157h360"/>
        <path fill="#19182b" d="M111 61h138l47 83v13H64v-13z"/>
        <path fill="#a05649" stroke="#291f36" strokeWidth="3" d="M111 55h138l47 88H64z"/>
        <path fill="#613d44" stroke="#f1b66b" strokeWidth="2" d="M120 64h120l35 70H85z"/>
        <path stroke="#362435" strokeWidth="2" d="M180 67v62"/>
        <path fill="#342640" stroke="#e0b875" d="M162 96l18-14 18 14-18 14z"/>
        <path stroke="#ffda7f" strokeWidth="3" d="M172 98l8-8 8 8M176 102l4-4 4 4"/>
        {[0,1].map(side => <g key={side} transform={side ? 'translate(360 0) scale(-1 1)' : ''}>
          {[0,1,2].map(i => <g key={i} transform={'translate('+(116-11*i)+' '+(71+24*i)+')'}>
            <path fill="#221e39" d="M0 0h22v11H0zM-2 12h26v2H-2z"/>
            <path stroke="#8bd6d3" d="M3 3h10M3 6h15M3 9h7"/>
            <path fill="#fbe3b9" d="M27 6h5v6h-5z"/>
          </g>)}
        </g>)}
      </svg>
      {agenda.map(({ agent, chair }, i) => {
        const row = Math.floor((i-1)/2)
        const left = chair ? 50 : i%2 ? 22 - row*4 : 78 + row*4
        return <button type="button" key={agent.id} aria-pressed={agent === active.agent}
          aria-label={agent.name + ' · ' + (chair ? 'Orchestrator' : agent.department)}
          style={{ left: left + '%', top: (chair ? 20 : 21 + row*31) + '%' }}
          onClick={() => { play(false); pick(agent.id) }}>
          <Portrait agent={agent} size={42} /><span>{agent.name}</span>
        </button>
      })}
    </div>
    {active && <section aria-label="Team report">
      <div className="meeting-speaker">
        <h3>{active.agent.name} · {active.chair ? 'Orchestrator' : active.agent.department}</h3>
        {participants.length > 1 && <>
          <button className="icon-btn" disabled={!connected} aria-label={running ? 'Pause debrief' : 'Play debrief'}
            onClick={() => play(!running)}><Icon name={running ? 'pause' : 'play'} /></button>
          <button className="icon-btn" aria-label="Next report" onClick={() => { play(false); pick(next) }}><Icon name="right" /></button>
        </>}
      </div>
      <p>{!live ? 'Switch to Live to review office tasks.' : active.summary}</p>
      {meeting && active.engaged && <>
        <div className="meeting-facts">
          <span>Delegated to <b>{active.assignments}</b></span><span>Contributors <b>{active.reports}</b></span><span>Issues <b>{active.issues}</b></span>
          {active.last && <time>{new Date(active.last).toLocaleString(undefined, {timeZone:zone || undefined})}</time>}
        </div>
        {active.excerpt && <blockquote><b>{active.excerpt.author} · {active.excerpt.kind}</b><p>{active.excerpt.text}</p></blockquote>}
      </>}
    </section>}
    <footer>Select a seat to inspect its report. The debrief replays task records without calling models.</footer>
  </dialog>
}
