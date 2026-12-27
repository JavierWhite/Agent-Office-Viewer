import { useId, useLayoutEffect, useRef, useState } from 'react'
import { projectRequest } from '../hooks/useAtlas'
import { loadAttachment, savedFolder, type ProjectAttachment } from '../hooks/projectSetup'
import { WorkflowSummary } from './WorkflowSummary'
import { PathMode } from './PathMode'
import { ProjectTree } from './ProjectTree'
import '../picker.css'

interface Props {
  value: ProjectAttachment | undefined
  onChange: (value: ProjectAttachment | undefined) => void
  onBusy: (busy: boolean) => void
}

export function ProjectPicker({ value, onChange, onBusy }: Props) {
  const pathId = useId()
  const [draft, setDraft] = useState<string>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [remembered, remember] = useState(() => sessionStorage.getItem(savedFolder))
  const [absolute, setAbsolute] = useState(false)
  const [runner, setRunner] = useState(value?.test ?? 'none')
  const tests = value?.tests ?? []
  const editing = draft !== undefined
  const unconfirmed = !!value && runner !== value.test
  const active = useRef(false)
  useLayoutEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  // Keep the enclosing task form locked until the selection is resolved or explicitly discarded.
  useLayoutEffect(() => {
    onBusy(pending || editing || unconfirmed)
  }, [pending, editing, unconfirmed, onBusy])

  function forget() {
    sessionStorage.removeItem(savedFolder)
    remember(null)
  }

  async function choose(path?: string) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      const project = await loadAttachment(projectRequest, path)
      if (!project || !active.current) return
      if (path === remembered && project.path !== path) throw new Error('Folder moved. Select it again.')
      sessionStorage.setItem(savedFolder, project.path)
      remember(project.path)
      setAbsolute(false)
      setRunner('none')
      onChange(project)
      setDraft(undefined)
    } catch (cause) {
      if (!active.current) return
      if (path === remembered) {
        forget()
        onChange(undefined)
      }
      setError(cause instanceof Error ? cause.message : 'Could not open this folder.')
      setDraft(path ?? '')
    } finally {
      setPending(false)
    }
  }

  function inspect() {
    const path = draft?.trim().replace(/^"(.*)"$/, '$1')
    if (path) void choose(path)
  }

  return (
    <fieldset className="project-picker" disabled={pending}>
      <legend>Project folder {!value && <span>Optional</span>}</legend>
      {value && <code className="project-path">{value.path}</code>}
      {!value && !editing && remembered && (
        <div className="project-recent">
          <code className="project-path">{remembered}</code>
          <div className="project-actions">
            <button type="button" onClick={() => void choose(remembered)}>Use reviewed folder</button>
            <button type="button" onClick={forget}>Forget</button>
          </div>
        </div>
      )}
      <div className="project-actions">
        <button type="button" className="project-select" onClick={() => void choose()}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path fillRule="evenodd" d="M1 2h5v1h2v1h7v10H1zm1 1v3h12V5H7V4H5V3zm0 4v6h12V7z" />
          </svg>
          {value ? 'Change folder' : 'Select folder'}
        </button>
        {!editing && (
          <button type="button" onClick={() => setDraft(value?.path ?? '')}>
            Enter path
          </button>
        )}
        {value && !editing && (
          <button type="button" onClick={() => {
            forget()
            onChange(undefined)
          }}>
            Detach
          </button>
        )}
      </div>
      {editing && (
        <>
          <label htmlFor={pathId}>Absolute folder path</label>
          <input
            id={pathId}
            autoFocus
            type="text"
            value={draft}
            spellCheck={false}
            autoComplete="off"
            placeholder="C:\Projects\MyApp"
            aria-invalid={!!error}
            onChange={(e) => {
              setDraft(e.target.value)
              setError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                inspect()
              }
            }}
          />
          <div className="project-actions">
            <button type="button" className="project-select" disabled={!draft.trim()} onClick={inspect}>
              Use folder
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(undefined)
                setError('')
              }}
            >
              {value ? 'Keep current folder' : 'Skip project'}
            </button>
          </div>
        </>
      )}
      {pending && <span role="status">Loading folder and test choices…</span>}
      {error && <span role="alert">{error}</span>}
      {value && !editing && !pending && (
        <>
          <div className="project-stack">
            {value.stack.length ? value.stack.join(' · ') : 'No stack detected'}
          </div>
          <WorkflowSummary workflow={value.workflow} />
          <div className="project-actions">
            <button type="button" onClick={() => void choose(value.path)}>Refresh setup</button>
          </div>
          <details className="project-preview" key={value.path}>
            <summary>File tree · {value.tree.length} listed{value.truncated ? ' · Partial preview' : ''}</summary>
            <PathMode absolute={absolute} select={setAbsolute} />
            <ProjectTree project={value} absolute={absolute} />
          </details>
          <label className="project-runner">
            Test runner
            <select
              disabled={!tests.length}
              value={runner}
              onChange={(e) => {
                setRunner(e.target.value)
                onChange({ ...value, test: 'none' })
              }}
            >
              <option value="none">{tests.length ? 'Do not run tests' : 'No supported tests found'}</option>
              {tests.map((test) => (
                <option key={test.id} value={test.id}>
                  {test.label}
                </option>
              ))}
            </select>
          </label>
          {runner !== 'none' && (
            <label className="project-trust">
              <input
                type="checkbox"
                required
                checked={value.test === runner}
                onChange={(e) => onChange({ ...value, test: e.target.checked ? runner : 'none' })}
              />
              <span>
                <strong>I trust this project and allow tests.</strong> Tests run proposed code in a temporary
                copy before review. Programs run with my account’s permissions and can access other files.
              </span>
            </label>
          )}
        </>
      )}
    </fieldset>
  )
}
