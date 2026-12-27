import { WorkflowSummary } from './WorkflowSummary'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { projectRequest } from '../hooks/useAtlas'
import { loadAttachment, savedFolder, type ProjectAttachment } from '../hooks/projectSetup'
import type { Mission, ProjectInfo, Review } from '../types/atlas'
import type { ProjectReview } from '../types/review'
import { Icon, type IconName } from './Icon'
import { ProjectTerminal } from './ProjectTerminal'
import { ProjectTree } from './ProjectTree'
import { PathMode } from './PathMode'
import { GitGraph } from './GitGraph'
import { ReviewPath } from './ReviewPath'

const views = [
  ['Git', 'branch'],
  ['File tree', 'code'],
  ['Plugins', 'chip'],
  ['Locations', 'briefcase'],
  ['Terminal', 'terminal'],
] as const satisfies readonly (readonly [string, IconName])[]
type View = (typeof views)[number][0]

export function ReviewProject({ mission, prepareTask }: {
  mission?: Mission
  prepareTask: (folder: ProjectAttachment) => void
}) {
  const [project, setProject] = useState<ProjectReview>()
  const [request, inspect] = useState<{ path: string; mode?: 'refresh' | 'attach' | 'restore' } | null>(() => {
    const path = sessionStorage.getItem(savedFolder)
    return path ? { path, mode: 'restore' } : null
  })
  const [pending, wait] = useState(false)
  const [draft, edit] = useState<string>()
  const [error, fail] = useState('')
  const [running, setRunning] = useState(false)
  const { state, hash, key } = useLocation()
  const initialView = hash === '#git' ? 'Git' : state?.view === 'Plugins' ? 'Plugins' : 'File tree'
  const [view, setView] = useState<View>(initialView)
  const [absolute, setAbsolute] = useState(false)
  const [graph, setGraph] = useState(true)
  const busy = pending || !!request || running
  const repo = project?.repository
  const proposal = mission?.project && (mission.status === 'review' || (
    mission.status === 'running' && mission.project.count > 0
  ))

  const visited = useRef<string>('')
  useEffect(() => {
    if (visited.current === key || running) return
    visited.current = key
    if (initialView !== 'File tree') {
      setView(initialView)
      if (initialView === 'Git') setGraph(true)
    }
    if (initialView !== 'File tree' || hash === '#project') {
      const panel = document.getElementById('project')
      panel?.focus({ preventScroll: true })
      panel?.scrollIntoView({ block: 'start' })
    }
  }, [initialView, hash, key, running])
  useEffect(() => {
    if (!request) return
    let current = true
    fail('')
    const response = request.mode === 'attach'
      ? loadAttachment(projectRequest, request.path)
      : projectRequest<ProjectReview>({ action: 'overview', path: request.path })
    response
      .then((data) => {
        if (!current || !data) return
        if (request.mode && data.path !== request.path) throw new Error('Folder moved. Select it again.')
        if ('tests' in data) return prepareTask(data)
        if (request.mode !== 'refresh') {
          setView(initialView)
          setAbsolute(false)
          setGraph(true)
        }
        setProject(data)
        sessionStorage.setItem(savedFolder, data.path)
        edit(undefined)
      })
      .catch((cause) => {
        if (!current) return
        fail(cause instanceof Error ? cause.message : 'Could not inspect the project.')
        edit(request.path)
        setProject(undefined)
        sessionStorage.removeItem(savedFolder)
      })
      .finally(() => {
        if (current) inspect(null)
      })
    return () => { current = false }
  }, [request, prepareTask, initialView])

  async function choose(task?: Mission) {
    if (busy) return
    wait(true)
    fail('')
    try {
      const selected = task
        ? await projectRequest<Review>({ action: 'review', id: task.id })
        : await projectRequest<ProjectInfo | null>({ action: 'pick' })
      if (selected) inspect({ path: selected.path })
    } catch (cause) {
      fail(cause instanceof Error ? cause.message : 'Could not select a folder.')
      edit(project?.path ?? '')
    } finally {
      wait(false)
    }
  }

  function detach() {
    sessionStorage.removeItem(savedFolder)
    fail('')
    edit(undefined)
    setProject(undefined)
  }

  return (
    <section className="panel hr-project" id="project" aria-label="Project" tabIndex={-1}>
      <div className="panel-head">
        <h2><Icon name="briefcase" size={21} />Project</h2>
        {project && (
          <div className="hr-actions">
            <button
              className="hr-link"
              disabled={busy}
              onClick={() => inspect({ path: project.path, mode: 'refresh' })}
            >
              Refresh
            </button>
            <button className="hr-link" disabled={busy} onClick={detach}>Detach</button>
            <PathMode absolute={absolute} select={setAbsolute} />
          </div>
        )}
      </div>
      <div className="hr-project-body">
        <div className="hr-folder">
          <div>
            {project ? (
              <>
                <h3>{project.name}</h3>
                <ReviewPath absolute={absolute} key={project.path} root={project.path} />
              </>
            ) : (
              <>
                <h3>{initialView === 'Git' ? 'Choose a repository to see its branch graph' : 'Inspect a local project'}</h3>
                <p className="hr-muted">
                  Preview its files, stack, Git history and plugins. This tab remembers the folder until you detach it.
                </p>
              </>
            )}
          </div>
          <div className="hr-actions">
            {project && draft === undefined && (
              <button className="control hr-primary" disabled={busy}
                onClick={() => inspect({ path: project.path, mode: 'attach' })}>
                Use in Atlas <Icon name="right" />
              </button>
            )}
            <button
              className={'control' + (project ? '' : ' hr-primary')}
              disabled={busy}
              onClick={() => void choose()}
            >
              <Icon name="briefcase" />{project ? 'Change folder' : 'Select folder'}
            </button>
            {draft === undefined && (
              <button className="control" disabled={busy} onClick={() => edit(project?.path ?? '')}>
                Enter path
              </button>
            )}
            {proposal && (
              <button className="hr-link" disabled={busy} onClick={() => void choose(mission)}>
                Use Atlas folder
              </button>
            )}
          </div>
        </div>
        {draft !== undefined && (
          <form
            className="hr-form"
            onSubmit={(event) => {
              event.preventDefault()
              const path = draft.trim().replace(/^"(.*)"$/, '$1')
              if (path && !busy) inspect({ path })
            }}
          >
            <label htmlFor="hr-root">Absolute folder path</label>
            <input
              id="hr-root"
              type="text"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              value={draft}
              placeholder="C:\Projects\MyApp"
              onChange={(e) => {
                fail('')
                edit(e.target.value)
              }}
            />
            <button className="control hr-primary" disabled={!draft.trim() || busy}>Inspect folder</button>
            <button type="button" className="hr-link" disabled={busy} onClick={() => {
              fail('')
              edit(undefined)
            }}>Cancel</button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        {(pending || request) && (
          <p className="hr-muted" role="status">
            {request?.mode === 'attach' ? 'Checking the folder and test choices…' :
              request ? 'Reading project metadata…' : 'Selecting folder…'}
          </p>
        )}
        {project && !pending && !request && draft === undefined && (
          <>
            <WorkflowSummary workflow={project.workflow} />
            <div className="hr-facts">
              <div>
                <h4>Tech stack</h4>
                <div className="hr-inline">
                  {project.stack.map((name) => <span className="chip" key={name}>{name}</span>)}
                  {!project.stack.length && <span className="hr-muted">No stack detected</span>}
                </div>
              </div>
              <div>
                <h4>Current branch</h4>
                {repo ? <code>{repo.branch}</code> : <span className="hr-muted">No Git data</span>}
              </div>
            </div>
            {project.notes.map((note, i) => <p className="hr-muted" key={i}>{note}</p>)}
            <div className="hr-tabs" role="group" aria-label="Project view">
              {views.map(([name, icon]) => (
                <button
                  key={name}
                  aria-pressed={view === name}
                  disabled={running && name !== view}
                  onClick={() => setView(name)}
                >
                  <Icon name={icon} size={16} />{name}
                  {name === 'Plugins' && <span>{project.plugins.length}</span>}
                </button>
              ))}
            </div>
            {view === 'Git' && (repo ? (
              <>
                <div className="hr-inline path-mode" role="group" aria-label="Git view">
                  <button className="inline-flex items-center gap-1" aria-pressed={!graph} onClick={() => setGraph(false)}>
                    Changes &amp; history · {repo.changes.length}
                  </button>
                  <button className="inline-flex items-center gap-1" aria-pressed={graph} onClick={() => setGraph(true)}>
                    <Icon name="branch" size={16} />Branch graph
                  </button>
                </div>
                {graph ? <GitGraph key={project.token} graph={repo.graph} /> : (
                  <div className="hr-git">
                    <div>
                      <h3>Working tree · {repo.changes.length} changes</h3>
                      <ul className="hr-paths">
                        {repo.changes.map((change) => (
                          <li key={change.path}>
                            <code className="chip">{change.status}</code>
                            <ReviewPath root={project.path} path={change.path} absolute={absolute} />
                          </li>
                        ))}
                      </ul>
                      {!repo.changes.length && <p className="hr-muted">No changes reported.</p>}
                    </div>
                    <div>
                      <h3>Commit history</h3>
                      <ol className="hr-history">
                        {repo.history.map((commit) => (
                          <li key={commit.hash}>
                            <strong>{commit.subject}</strong>
                            <div>
                              <code>{commit.hash.slice(0, 8)}</code> · {new Date(commit.at).toLocaleString()}
                            </div>
                          </li>
                        ))}
                      </ol>
                      {!repo.history.length && <p className="hr-muted">No commits reported.</p>}
                    </div>
                  </div>
                )}
              </>
            ) : <p className="hr-muted">No Git repository was detected in this folder.</p>)}
            {view === 'File tree' && <ProjectTree absolute={absolute} project={project} />}
            {view === 'Plugins' && (
              project.plugins.length ? (
                <ul className="hr-list">
                  {project.plugins.map((plugin) => (
                    <li key={plugin.path + plugin.name}>
                      <div className="hr-inline">
                        <strong>{plugin.name}</strong>
                        {plugin.kind && <span className="chip">MCP declaration</span>}
                        <Link className="underline" to="/settings#integrations" state={{ plugin: plugin.name, kind: plugin.kind }}>Track in Settings</Link>
                        {plugin.version && <code>{plugin.version}</code>}
                        {plugin.enabled !== undefined && (
                          <span className="chip">{plugin.enabled ? 'Enabled in file' : 'Disabled in file'}</span>
                        )}
                      </div>
                      <ReviewPath absolute={absolute} root={project.path} path={plugin.path} />
                    </li>
                  ))}
                </ul>
              ) : <p className="hr-muted">No plugins found in the inspected project files.</p>
            )}
            {view === 'Locations' && (
              <ul className="hr-list">
                {[{ label: 'Project root', path: '' }, ...project.locations].map((location) => (
                  <li key={location.path}>
                    <strong>{location.label}</strong>
                    <ReviewPath absolute={absolute} root={project.path} path={location.path} />
                  </li>
                ))}
              </ul>
            )}
            {view === 'Terminal' && (
              <ProjectTerminal
                key={project.token}
                project={project}
                running={running}
                setRunning={setRunning}
              />
            )}
          </>
        )}
      </div>
    </section>
  )
}
