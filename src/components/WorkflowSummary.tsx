import type { ProjectWorkflow } from '../types/projectWorkflow'

export function WorkflowSummary({ workflow, expanded = false }: { workflow?: ProjectWorkflow; expanded?: boolean }) {
  if (!workflow) return <p role="alert">Setup unavailable. Refresh the folder before starting.</p>
  const { files, tests, roles, rules } = workflow
  if (!files.length) return <p>No supported setup files found. Office defaults are available.</p>
  return (
    <details className="workflow-summary" open={expanded}>
      <summary>Project setup · {files.length} {files.length === 1 ? 'file' : 'files'}</summary>
      <p>{files.map(file => file.name + (file.status === 'skipped' ? ' (skipped)' : '')).join(' · ')}</p>
      {!!roles.length && <p><strong>Suggested teams</strong> {roles.join(', ')}</p>}
      {!!tests.length && <p><strong>Suggested checks</strong> {tests.join(', ')}</p>}
      {!!rules.length && <ul>{rules.map(rule => <li key={rule}>{rule}</li>)}</ul>}
      <p>Only the preferences shown can guide this task. Other instructions, plugins, hooks and commands stay unchanged. Tests require separate permission.</p>
    </details>
  )
}
