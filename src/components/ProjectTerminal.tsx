import { useState } from 'react'
import { projectRequest } from '../hooks/useAtlas'
import type { ProjectReview, TerminalResult } from '../types/review'
import { Icon } from './Icon'

type Props = {
  project: ProjectReview
  running: boolean
  setRunning: (running: boolean) => void
}

export function ProjectTerminal({ project, running, setRunning }: Props) {
  const [name, select] = useState(project.commands[0]?.command)
  const choice = project.commands.find((item) => item.command === name?.trim())
  const [confirming, confirm] = useState(false)
  const [result, setResult] = useState<TerminalResult>()
  const [failure, fail] = useState('')
  async function run() {
    if (!confirming || !choice || running) return
    confirm(false)
    setRunning(true)
    setResult(undefined)
    fail('')
    try {
      const { token } = project
      setResult(await projectRequest<TerminalResult>({
        action: 'terminal',
        path: project.path,
        token,
        command: choice.command,
        confirmed: 'true',
      }))
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Unable to run this command.')
    } finally {
      setRunning(false)
    }
  }
  if (!project.commands.length) return <p className="hr-muted">No commands available for this folder.</p>
  return (
    <div className="hr-terminal">
      <label htmlFor="hr-command">Project terminal</label>
      <form className="hr-command" onSubmit={(event) => {
        event.preventDefault()
        if (choice && !running) confirm(true)
      }}>
        <code aria-hidden="true">$</code>
        <input
          id="hr-command" autoComplete="off" spellCheck={false} dir="ltr" maxLength={80}
          value={name} disabled={running || confirming}
          onChange={(e) => select(e.target.value)}
          aria-describedby="hr-options"
        />
        {!confirming && (
          <button type="submit" className="control" disabled={running || !choice}>
            <Icon name="terminal" />Review command
          </button>
        )}
      </form>
      <p id="hr-options" className="hr-muted">Type or choose one of these supported commands.</p>
      <div className="hr-inline hr-presets">
        {project.commands.map(({ command }) => (
          <button key={command} type="button" className="chip" disabled={running || confirming}
            aria-pressed={command === choice?.command} onClick={() => select(command)}>
            {command}
          </button>
        ))}
      </div>
      {confirming && choice && (
        <div className="hr-confirm" role="group" aria-label="Confirm terminal command">
          <strong>Run <code dir="ltr">{choice.command}</code> once?</strong>
          <code dir="ltr">{project.path}</code>
          <p>
            {choice.runsCode
              ? 'Only run code you trust. The script runs in a temporary copy with your account’s permissions and can access other files.'
              : 'This command reads information about the selected project.'}
          </p>
          <div className="hr-actions">
            <button className="control" autoFocus onClick={() => confirm(false)}>Cancel</button>
            <button className="control hr-primary" onClick={() => void run()}>
              <Icon name="play" size={15} />Run once
            </button>
          </div>
        </div>
      )}
      {failure && <p role="alert">{failure} Refresh the project to reload available commands.</p>}
      {running && <p role="status">Running {name}…</p>}
      {result && (
        <div className="hr-output">
          <div role="status">
            <code dir="ltr">$ {result.command}</code>
            <span>Exit {result.exitCode} · {result.durationMs.toLocaleString()} ms</span>
          </div>
          <pre tabIndex={0} dir="ltr" aria-label="Command output">{result.output || 'No output.'}</pre>
          {result.truncated && <span>Output shortened.</span>}
        </div>
      )}
    </div>
  )
}
