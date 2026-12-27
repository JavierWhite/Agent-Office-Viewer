import { Link } from 'react-router-dom'
import type { OfficeSession } from '../types/sessionOptions'
import { SystemUsage } from './SystemUsage'
import { ProductionStatus } from './ProductionStatus'
import type { AtlasController } from '../hooks/useAtlas'
import type { ProjectAttachment } from '../hooks/projectSetup'
import type { Agent } from '../types/agent'
import { Icon } from './Icon'
import { ReviewProject } from './ReviewProject'
import { ModelUsage } from './ModelUsage'
import { SessionUsage } from './SessionUsage'
import { TaskReview } from './TaskReview'
import { LiveAgentStatus, type Workflow } from './LiveAgentStatus'
import { DashboardHistory } from './DashboardHistory'
import type { Inbox } from '../hooks/useInbox'
import './humanReview.css'

export function HumanReview({ agents, office, live, workflow, inbox, zone, prepareTask, session, configureSession }: {
  session: OfficeSession | null
  configureSession: () => void
  prepareTask: (folder: ProjectAttachment) => void
  zone: string
  agents: Agent[]
  office: AtlasController
  live: boolean
  workflow: Workflow
  inbox: Inbox
}) {
  const current = office.missions[0]
  return (
    <div className="human-review">
      <div className="hr-heading">
        <h2 className="display">Human review</h2>
        <div className="hr-actions">
          <span className="chip" role="status">
            <Icon name={live ? 'live' : 'demo'} size={16} />
            {!live ? 'Demo office' : office.connected ? 'Atlas connected' : 'Connecting to Atlas…'}
          </span>
          {live && <Link className="control" to="/review#git"><Icon name="branch" size={16} />Git graph</Link>}
          {live && <a className="control" href="#project"><Icon name="briefcase" size={16} />Project folder</a>}
        </div>
      </div>
      {live && <LiveAgentStatus zone={zone} workflow={workflow} />}
      {live && <ProductionStatus zone={zone} />}
      {live && <SystemUsage session={session} configure={configureSession} connected={office.connected} zone={zone} />}
      {live && <ModelUsage live={live} zone={zone} compact />}
      {live && <DashboardHistory office={office} inbox={inbox} />}
      <div className="hr-dashboard">
        <TaskReview office={office} live={live} />
        <SessionUsage agents={agents} live={live} />
      </div>
      {live ? (
        <ReviewProject mission={current} prepareTask={prepareTask} />
      ) : (
        <section className="panel hr-message">
          <Icon name="briefcase" />
          Switch to Live to inspect a local project or run a command.
        </section>
      )}
    </div>
  )
}
