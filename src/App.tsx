import { useCapacity } from './hooks/useCapacity'
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useState, useLayoutEffect, useRef } from 'react'
import type { ProjectAttachment } from './hooks/projectSetup'
import { useAgents } from './hooks/useAgents'
import { useInbox } from './hooks/useInbox'
import { OfficePulse } from './components/OfficePulse'
import { OfficeCanvas } from './components/OfficeCanvas'
import { AgentChat } from './components/AgentChat'
import { AgentDetailPanel } from './components/AgentDetailPanel'
import { TaskBar } from './components/TaskBar'
import { MissionPanel } from './components/MissionPanel'
import { ClearAgents } from './components/ClearAgents'
import { Roster } from './components/Roster'
import { Brand } from './components/Brand'
import { GroupedView } from './components/GroupedView'
import { Stats } from './components/Stats'
import { FiltersBar, type ChangeFilter } from './components/FiltersBar'
import { Icon } from './components/Icon'
import { Connection } from './components/Connection'
import { LiveAgentStatus } from './components/LiveAgentStatus'
import { Hierarchy } from './components/Hierarchy'
import type { Mission } from './types/atlas'
import { ranges } from './types/feed'
import type { Agent } from './types/agent'
import { HumanReview } from './components/HumanReview'
import { useServices } from './hooks/useServices'
import { ServerRoom } from './components/ServerRoom'
import { OfficeClock, savedZone } from './components/OfficeClock'
import { Settings } from './components/Settings'
import { Setup } from './components/Setup'
import { useSetup, type SetupState } from './hooks/useSetup'
import { useOfficeWindow, type OfficeWindow } from './hooks/useOfficeWindow'
import { CloseOffice } from './components/CloseOffice'
import { OfficeClosed } from './components/OfficeClosed'
import { SessionChoices } from './components/SessionChoices'
import type { OfficeSession } from './types/sessionOptions'
import { useDashboardTabs } from './hooks/useDashboardTabs'
import './settings.css'

export function App() {
  const setup = useSetup()
  const tab = useOfficeWindow()
  if (tab.closed) return <OfficeClosed />
  if (setup.session === undefined) return <Setup setup={setup} />
  return <Office key={setup.session ? 'live' : 'demo'} initial={setup.session} setup={setup} stop={tab.stop} />
}

function Office({ initial, setup, stop }: {
  initial: OfficeSession | null; setup: SetupState; stop: OfficeWindow['stop']
}) {
  const { agents, visible, filters, changeFilters, connection, labels, office, workflow, sessions, rename, clear, restoreCleared, setGender, dress } =
    useAgents(!initial)
  const { live, loading, error, sources, range } = connection
  const [localSession, setSession] = useState(initial)
  const navigation = useDashboardTabs()
  const [settings, setSettings] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [seen, setSeen] = useState<number>()
  const shared = live && office.connected ? office.session : undefined
  const session = shared && (!localSession || shared.started !== localSession.started ||
    shared.revision >= localSession.revision) ? shared : localSession
  useEffect(() => {
    if (shared && (!localSession || shared.started !== localSession.started ||
      shared.revision > localSession.revision)) setSession(shared)
  }, [shared, localSession])
  function configureSession() {
    if (!live) return setup.open()
    if (office.connected) {
      setSettings(true)
      return
    }
    // Re-read choices if the live stream is reconnecting.
    void fetch('/api/session', {
      headers: { 'X-Agent-Office': '1' }, cache: 'no-store', signal: AbortSignal.timeout(4500),
    }).then(async res => {
      if (res.ok) {
        const next: OfficeSession = await res.json()
        if (Number.isSafeInteger(next?.revision)) setSession(next)
      }
    }).catch(() => { /* Keep the last received choices if the office is offline. */ })
      .finally(() => setSettings(true))
  }
  const launch = session && !session.remember && session.started !== seen
  const services = useServices(office, live)
  const usageKey = session?.started + '-' + session?.metrics
  const inbox = useInbox(office, sources)
  const warnings = inbox.visible.filter((notice) => notice.kind === 'source')
  const { pathname } = useLocation()
  const [menu, setMenu] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const reviewVisible = navigation.visible.some(([path]) => path === '/review')
  const navigate = useNavigate()
  const [handoff, setHandoff] = useState<ProjectAttachment>()
  const prepareTask = useCallback((folder: ProjectAttachment) => {
    setHandoff(folder)
    navigate('/')
  }, [navigate])
  const swarm = useRef<((m: Mission) => void) | null>(null)
  const [feed, setFeed] = useState(false)
  const [zone, setZone] = useState(savedZone)
  const [capacity, setCapacity] = useCapacity(live)
  function changeZone(value: string) {
    localStorage.setItem('office.timezone', value)
    setZone(value)
  }
  const [selection, select] = useState<{ id: string; screen: boolean }>()
  const id = selection?.id
  const screen = selection?.screen ?? false
  const [dark, setDark] = useState(() => localStorage.getItem('office.theme') !== 'light')
  useLayoutEffect(() => {
    const theme = dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#191d29' : '#fffdf6')
    localStorage.setItem('office.theme', theme)
  }, [dark])
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const selected = agents.find((a) => a.id === id)
  function inspect(agent?: Agent, screen = false) {
    select(agent ? { id: agent.id, screen } : undefined)
  }
  const change: ChangeFilter = (patch) => {
    select(undefined)
    changeFilters(patch)
  }
  useEffect(() => {
    select(undefined)
  }, [pathname])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') select(undefined)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  function showFeed(open: boolean) {
    select(undefined)
    setFeed(open)
  }
  const detail = selected && (
    <AgentDetailPanel
      key={selected.id}
      label={live && Object.hasOwn(labels, selected.id) ? labels[selected.id] : undefined}
      agent={selected}
      agents={agents}
      office={office}
      live={live}
      screen={screen}
      inspect={inspect}
      setGender={setGender}
      dress={dress}
      rename={live && !selected.voice ? rename : undefined}
    />
  )
  const grouped = (by: 'department' | 'modelType') => (
    <div className={selected ? 'workspace' : ''}>
      <GroupedView agents={agents} by={by} inspect={inspect} />
      {detail}
    </div>
  )
  return (
    <>
      <a className="skip-office" href="#office-content">Skip to workspace</a>
      <header className="header" onKeyDown={event => {
        if (event.key === 'Escape' && menu) {
          event.stopPropagation()
          setMenu(false)
          menuButton.current?.focus()
        }
      }}>
        <div className="office-rail">
          <div className="rail-brand">
            <Brand />
            {reviewVisible && <NavLink to="/review" className="quick-review" onClick={() => setMenu(false)}
              aria-label="Human Review"><Icon name="check" size={16} />Review</NavLink>}
            <button type="button" className="menu-switch" ref={menuButton} aria-label="Dashboard navigation"
              aria-controls="office-nav" aria-expanded={menu} onClick={() => setMenu(value => !value)}>
              <Icon name={menu ? 'close' : 'menu'} />
            </button>
          </div>
          <nav id="office-nav" aria-label="Dashboard" className={menu ? 'shown' : ''}>
            {navigation.visible.map(([to, icon, label]) => (
              <NavLink to={to} key={to} onClick={() => setMenu(false)}>
                <Icon name={icon} size={19} />
                {label}
              </NavLink>
            ))}
          </nav>
          <OfficeClock zone={zone} setZone={changeZone} />
        </div>
        <div className="office-toolbar">
          <div className="shell top">
            <div className="source-range">
              <Icon name={live ? 'history' : 'demo'} size={17} />
              {live ? <>Session range <strong>{ranges[range]}</strong></> : <strong>Demo data</strong>}
            </div>
            <div className="header-actions">
              <button
                className="control theme-toggle"
                type="button"
                aria-label="Dark mode"
                aria-pressed={dark}
                title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={() => setDark((value) => !value)}
              >
                <Icon name={dark ? 'sun' : 'moon'} size={20} />
              </button>
              {initial ? <Connection
                state={connection}
                showDemo={() => void setup.enter('demo', false)}
                reset={() => {
                  setFeed(false)
                  select(undefined)
                }}
              /> : <button className="mode control" onClick={setup.open} title="Open setup to connect live">
                <Icon name="demo" size={20} /> Demo mode <Icon name="down" size={15} />
              </button>}
              <button className="control theme-toggle" type="button" aria-label="Close office"
                title="Stop the local server and close Agent Office" onClick={() => setLeaving(true)}>
                <Icon name="power" size={20} />
              </button>
              </div>
          </div>
        </div>
      </header>
      <main className="shell" id="office-content" tabIndex={-1}>
        {setup.release && <div className="feed-state" role="status">
          <Icon name="bell" />
          <a href={setup.release.url} className="underline" target="_blank" rel="noreferrer">
            Agent Office {setup.release.latest} is available on GitHub
          </a>
          <button type="button" aria-label="Dismiss update" onClick={setup.dismiss}><Icon name="close" /></button>
        </div>}
        {session?.warning && <div className="feed-state" role="alert">{session.warning}</div>}
        {live && (loading || error || warnings.length > 0) && (
          <div className="feed-state" role="status">
            <Icon name="live" />
            {loading ? 'Reading local sessions…' : error || 'Check data sources in Live mode'}
            {!loading && !error && <button className="underline"
              onClick={() => inbox.mark(warnings.map((n) => n.id), true)}>Dismiss</button>}
            {error && (
              <button className="underline" onClick={() => connection.connect(true, range)}>
                Retry
              </button>
            )}
          </div>
        )}
        <Routes>
          <Route
            path="/"
            element={
              <>
                {initial && <TaskBar
                  session={session}
                  handoff={handoff}
                  consumeHandoff={() => setHandoff(undefined)}
                  swarm={swarm}
                  office={office}
                  live={live}
                  sessions={sessions}
                  workers={error ? [] : agents.filter(a => !a.id.startsWith('office:') && a.runtimeStatus === 'running')}
                  open={feed && !selected}
                  toggle={showFeed}
                  begin={() => {
                    if (!live) connection.connect(true, range)
                    showFeed(true)
                  }}
                />}
                <FiltersBar agents={agents} filters={filters} change={change} />
                <OfficePulse agents={agents} office={office} live={live} workflow={workflow} services={services} zone={zone} />
                <div className="workspace">
                  <OfficeCanvas
                    capacity={capacity}
                    services={services.lights}
                    zone={zone}
                    agents={agents}
                    visible={visible}
                    selected={id}
                    screen={screen}
                    inspect={inspect}
                    paused={paused}
                    setPaused={setPaused}
                  />
                  {detail ??
                    (live && feed ? (
                      <MissionPanel
                        followUp={(m) => swarm.current?.(m)}
                        key={office.missions[0]?.id}
                        office={office}
                        close={() => showFeed(false)}
                      />
                    ) : (
                      <Roster
                        visible={
                          live
                            ? [...visible.filter((a) => !a.voice), ...visible.filter((a) => a.voice)]
                            : visible
                        }
                        total={agents.length}
                        inspect={inspect}
                        search={filters.search}
                        change={change}
                        actions={live && <ClearAgents agents={agents} office={office} clear={clear} restore={restoreCleared} />}
                      />
                    ))}
                </div>
              </>
            }
          />
          <Route
            path="/hierarchy"
            element={
              <div className={selected ? 'workspace' : ''}>
                <div className="human-review">
                  {live && <LiveAgentStatus workflow={workflow} zone={zone} expanded />}
                  <h2 className="display">{live ? 'Office roles and seats' : 'Demo hierarchy'}</h2>
                  <Hierarchy agents={agents} inspect={inspect} selected={id} />
                </div>
                {detail}
              </div>
            }
          />
          <Route path="/departments" element={grouped('department')} />
          <Route path="/models" element={grouped('modelType')} />
          <Route path="/stats" element={<Stats key={usageKey} agents={agents} live={live} zone={zone} workflow={workflow} />} />
          <Route path="/review" element={
            <HumanReview key={usageKey} session={session} configureSession={configureSession} zone={zone} office={office} live={live} agents={agents} workflow={workflow} inbox={inbox}
              prepareTask={prepareTask} />
          } />
          <Route path="/servers" element={
            <ServerRoom view={services} zone={zone} retry={office.reconnect} />
          } />
          <Route path="/settings" element={
            <Settings setup={setup} navigation={navigation} office={office} live={live} connection={connection} zone={zone} setZone={changeZone}
              session={session} configureSession={configureSession}
              agents={agents} capacity={capacity} setCapacity={setCapacity} />
          } />
          <Route path="*" element={<NavLink to="/">Return to office</NavLink>} />
        </Routes>
      </main>
      {live && <AgentChat key={session?.started} office={office} />}
      {leaving && <CloseOffice stop={stop} close={() => setLeaving(false)} />}
      {(settings || launch) && session && <SessionChoices key={session.started + '-' + session.revision}
        current={session} initial={!!launch} close={(saved, project) => {
          if (saved) setSession(saved)
          setSeen(session.started)
          setSettings(false)
          if (project) {
            if (!live) connection.connect(true, range)
            navigate('/review#project')
          }
        }} />}
    </>
  )
}
