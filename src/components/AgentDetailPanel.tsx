import { useEffect, useRef, useState } from 'react'
import type { Agent, AgentGender, Wardrobe } from '../types/agent'
import { personalities } from '../data/personalities'
import { defaultGender } from '../engine/identity'
import { EditLabel } from './EditLabel'
import type { Label } from '../hooks/useAgents'
import { openAgentChat, type AtlasController } from '../hooks/useAtlas'
import { PixelWardrobe } from './PixelWardrobe'
import { AgentScreen } from './AgentScreen'
import { AgentManager } from './AgentManager'
import { AgentTools } from './AgentTools'
import { loadIntegrations } from '../engine/integrations'
import { Link } from 'react-router-dom'

import { Icon } from './Icon'
import { Portrait } from './Portrait'
import { ProfilePicture } from './ProfilePicture'
import { Status } from './Status'
import './detailTabs.css'

export type Inspect = (agent?: Agent, screen?: boolean) => void

export function AgentDetailPanel({
  agent,
  agents,
  office,
  live,
  screen,
  setGender,
  dress,
  inspect,
  rename,
  label,
}: {
  agent: Agent
  agents: Agent[]
  office: AtlasController
  live: boolean
  screen: boolean
  setGender: (agent: Agent, gender: AgentGender | undefined) => void
  dress: (agent: Agent, patch: Wardrobe) => void
  inspect: Inspect
  label?: Label
  rename?: (id: string, label?: Label) => void
}) {
  const [inventory] = useState(loadIntegrations)
  const assigned = inventory.filter(item => item.tracked && (!item.agent || item.agent === agent.id))
  const personality = live ? agent.voice : personalities[agent.id]
  const panel = useRef<HTMLElement>(null)
  const parent = agents.find((a) => a.id === agent.parentAgentId)
  const children = agents.filter((a) => a.parentAgentId === agent.id)
  useEffect(() => {
    panel.current?.scrollTo(0, 0)
    // The roster button disappears when details replace the list. Keep Tab navigation in this panel.
    if (document.activeElement === document.body) {
      panel.current
        ?.querySelector<HTMLButtonElement>('.detail-tabs [aria-pressed="true"]')
        ?.focus({ preventScroll: true })
    }
    if (window.innerWidth <= 900) panel.current?.scrollIntoView({ block: 'start' })
  }, [agent.id, screen])
  return (
    <aside
      ref={panel}
      className={'panel detail' + (screen ? ' detail-screen' : '')}
      aria-label="Agent details"
    >
      <div className="panel-head">
        <h2>Agent details</h2>
        <button className="icon-btn" aria-label="Close details" onClick={() => inspect()}>
          <Icon name="close" size={22} />
        </button>
      </div>
      <div className="detail-tabs" role="group" aria-label="Agent view">
        <button type="button" aria-pressed={!screen} onClick={() => inspect(agent)}>
          <Icon name="group" size={17} />
          Profile
        </button>
        <button
          type="button"
          aria-pressed={screen}
          onClick={() => inspect(agent, true)}
        >
          <Icon name="terminal" size={17} />
          Screen
        </button>
      </div>
      {screen ? (
        <AgentScreen
          agent={agent}
          agents={agents}
          office={office}
          live={live}
          inspect={(a) => inspect(a, true)}
        />
      ) : (
        <div className="p-5 space-y-5">
          {live && agent.id.startsWith('office:') && <AgentManager id={agent.id} office={office} />}
          {live && agent.id.startsWith('office:') && <AgentTools id={agent.id} office={office} />}
          {!live && <Link className="control w-full" to="/settings#live-team" state={{ resident: 'office:' + agent.id }}>
            <Icon name="gear" size={16} /> Manage in Live mode
          </Link>}
          <PixelWardrobe agent={agent} change={outfit => dress(agent, { outfit })} />
          <div className="flex items-center gap-4">
            <ProfilePicture agent={agent} />
            <div className="min-w-0">
              <h3 className="display text-[32px] leading-none mb-2">{agent.name}</h3>
              <Status value={agent.status} runtime={agent.runtimeStatus} />
            </div>
          </div>
          {live && agent.id.startsWith('office:') && (
            <button type="button" className="control w-full" onClick={() => openAgentChat(agent.id)}>
              <Icon name="chat" size={17} /> Chat with {agent.name}
            </button>
          )}
          <label className="flex items-center justify-between gap-2 text-sm font-semibold">
            Gender
            <select
              className="chip"
              value={agent.gender ?? ''}
              onChange={(event) => {
                const choice = event.target.value
                setGender(agent, choice === 'male' || choice === 'female' ? choice : undefined)
              }}
            >
              <option value="">Auto · {defaultGender(agent.name) === 'male' ? 'Male' : 'Female'}</option>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </label>
          {personality && <p className="voice">{personality}</p>}
          {live && agent.id.startsWith('office:') && <section>
            <h4>Inventory labels</h4>
            {assigned.map(item => <p key={JSON.stringify(item)}>{item.name} · {item.kind}</p>)}
            {!!assigned.length && <p className="text-sm">Names only. Access is controlled in Plugins &amp; MCP above.</p>}
            <Link className="underline text-sm" to="/settings#integrations">Manage integrations</Link>
          </section>}
          {rename && <EditLabel agent={agent} agents={agents} label={label} save={rename} />}
          <dl className="space-y-3">
            {agent.role && (
              <div>
                <dt>Role</dt>
                <dd>{agent.role}</dd>
              </div>
            )}
            <div>
              <dt>{agent.status === 'working' ? 'Software' : 'Last software'}</dt>
              <dd>{agent.tool || 'Not reported'}</dd>
            </div>
            <div>
              <dt>Department</dt>
              <dd>{agent.department}</dd>
            </div>
            <div>
              <dt>Harness</dt>
              <dd>{agent.harness}{agent.desktop && agent.harness !== 'Claude Desktop' && ' · Desktop app'}</dd>
            </div>
            <div>
              <dt>{!live ? 'Demo model' : agent.id.startsWith('office:') ? agent.status === 'working' ? 'Routed model' : 'Configured or assigned model' : 'Reported model'}</dt>
              <dd>{agent.model}</dd>
            </div>
            <div>
              <dt>Deployment</dt>
              <dd className="chip capitalize">
                <Icon name={agent.modelType} size={15} />
                {agent.modelType}
              </dd>
            </div>
            {agent.updatedAt && (
              <div>
                <dt>Last activity</dt>
                <dd>{new Date(agent.updatedAt).toLocaleString()}</dd>
              </div>
            )}
          </dl>
          <section>
            <h4>Skills</h4>
            <div className="flex flex-wrap gap-2">
              {agent.skills.length
                ? agent.skills.map((skill) => (
                    <span className="chip" key={skill}>
                      {skill}
                    </span>
                  ))
                : 'Not reported'}
            </div>
          </section>
          {agent.parentAgentId && (
            <section>
              <h4>Reports to</h4>
              {parent && (
                <button className="relative-link" onClick={() => inspect(parent)}>
                  <Portrait agent={parent} size={28} />
                  {parent.name}
                  <Icon name="right" size={14} />
                </button>
              )}
              {!parent && <code className="text-xs">{agent.parentAgentId}</code>}
            </section>
          )}
          {children.length > 0 && (
            <section>
              <h4>Direct reports</h4>
              {children.map((child) => (
                <button className="relative-link" key={child.id} onClick={() => inspect(child)}>
                  <Portrait agent={child} size={28} />
                  {child.name}
                  <Icon name="right" size={14} />
                </button>
              ))}
            </section>
          )}
        </div>
      )}
    </aside>
  )
}
