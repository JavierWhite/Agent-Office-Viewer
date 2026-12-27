import { useEffect, useRef, useState } from 'react'
import { leads } from '../data/crew'
import type { ProjectAttachment } from '../hooks/projectSetup'
import { selectedHints, type WorkflowApproval } from '../types/projectWorkflow'
import { WorkflowSummary } from './WorkflowSummary'
import { Icon } from './Icon'

interface Props {
  project: ProjectAttachment
  selected: string[]
  full: boolean
  swarm: boolean
  hosted: boolean
  efficient: boolean
  rounds: boolean
  busy: boolean
  cancel: () => void
  start: (approval: WorkflowApproval, ids: string[]) => void
}

export function WorkflowDialog({ project, selected, full, swarm, hosted, efficient, rounds, busy, cancel, start }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const flow = project.workflow
  const [mode, setMode] = useState<WorkflowApproval['mode'] | undefined>(flow?.files.length ? undefined : 'default')
  const [suggested, setSuggested] = useState(false)
  const sources = [...new Set(flow?.sources.map(source => source.name))]
  const [chosen, setChosen] = useState(sources)
  const available = !hosted && sources.length > 0
  const preview = flow && mode === 'project' ? { ...flow, ...selectedHints(flow.sources, chosen) } : flow
  const matching = leads.filter(lead => preview?.roles.includes(lead.department))
  const useTeams = mode === 'project' && !!matching.length && !selected.length && !full && !swarm
  const team = useTeams && suggested ? matching.map(a => a.id) : selected
  const runner = project.tests.find(test => test.id === project.test)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className="panel session-dialog workflow-dialog" aria-labelledby="workflow-title"
      onCancel={e => { e.preventDefault(); if (!busy) cancel() }}>
      <div className="panel-head">
        <h2 id="workflow-title">Review workflow</h2>
        <button type="button" aria-label="Back to task" disabled={busy} onClick={cancel}><Icon name="close" /></button>
      </div>
      <div className="session-body">
        <div className="workflow-brief">
          <strong>{project.path.split(/[\\/]/).at(-1)}</strong>
          <p>{swarm ? 'Swarm' : full ? 'Full team' : team.length
            ? leads.filter(a => team.includes(a.id)).map(a => a.department).join(', ') : 'Atlas selects teams'}
            {' · '}{hosted ? 'Hosted GPT‑6 planning' : efficient ? 'Local · smaller leads preferred' : 'Local · standard leads'}
            {rounds && ' · Management rounds'}</p>
          <p>{runner ? 'Authorized test · ' + runner.label : 'No tests authorized'}</p>
        </div>
        <WorkflowSummary workflow={preview} expanded />
        <fieldset disabled={busy}>
          <legend>Setup for this task</legend>
          <label>
            <input type="radio" name="workflow" checked={mode === 'default'} onChange={() => setMode('default')} />
            <span><strong>Office defaults</strong><small>Use your task settings and skip detected suggestions.</small></span>
          </label>
          {!!flow?.files.length && <label>
            <input type="radio" name="workflow" disabled={!available} checked={mode === 'project'} onChange={() => setMode('project')} />
            <span><strong>Project workflow</strong><small>{hosted ? 'Turn off hosted Atlas to use project preferences.'
              : available ? 'Include the suggestions above in local planning.' : 'No supported preferences found.'}</small></span>
          </label>}
          {mode === 'project' && sources.length > 1 && (
            <div className="workflow-sources">
              <strong>Use preferences from</strong>
              {sources.map(name => <label key={name}>
                <input type="checkbox" checked={chosen.includes(name)} onChange={e => {
                  setSuggested(false)
                  setChosen(e.target.checked ? [...chosen, name] : chosen.filter(file => file !== name))
                }} />{name}
              </label>)}
              {!chosen.length && <p role="alert">Select a source or choose Office defaults.</p>}
            </div>
          )}
          {useTeams && <label>
            <input type="checkbox" checked={suggested} onChange={e => setSuggested(e.target.checked)} />
            Use suggested leads · {matching.map(a => a.name).join(', ')}
          </label>}
        </fieldset>
        <p className="session-notice"><Icon name="shield" />
          <span>{mode === 'default' && flow?.files.length ? 'Office defaults may differ from your project instructions. ' : ''}
            {mode === 'project' && 'Selected preferences will change planning for this task only. '}
            Workflow files are protected. You’ll review proposed edits separately.</span>
        </p>
        <div className="session-actions">
          <button type="button" disabled={busy} onClick={cancel}>Edit task</button>
          <button type="button" className="control" disabled={!mode || !flow || busy || (mode === 'project' && (!available || !chosen.length))}
            onClick={() => mode && flow && start({
              approved: true, revision: flow.revision, mode, ...(mode === 'project' && { sources: chosen }),
            }, team)}>
            {busy ? 'Starting…' : 'Approve and start'} <Icon name="right" />
          </button>
        </div>
      </div>
    </dialog>
  )
}
