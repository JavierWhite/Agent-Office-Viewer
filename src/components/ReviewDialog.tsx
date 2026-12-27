import { useEffect, useMemo, useRef, useState } from 'react'
import { projectRequest } from '../hooks/useAtlas'
import type { Mission, Review } from '../types/atlas'
import { displayPath } from '../engine/revisions'
import { PathMode } from './PathMode'
import { Icon } from './Icon'
import { diff, context } from './diff'
import '../review.css'

const results = { passed: 'Tests passed', failed: 'Tests failed', error: 'Test error', empty: 'No tests ran' }

export function ReviewDialog({ mission, close }: { mission: Mission; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [review, setReview] = useState<Review>()
  const [attempt, retry] = useState(0)
  const [absolute, setAbsolute] = useState(false)
  const [index, select] = useState(0)
  const [expanded, expand] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<'apply' | 'reject'>()
  const project = mission.project
  const live = mission.status === 'running'
  const revision = live ? mission.events.filter((e) => e.kind === 'file').length : -1
  const result = project?.result
  const file = review?.files[index]
  const rows = useMemo(() => (file ? diff(file) : []), [file])
  const compact = useMemo(() => context(rows), [rows])
  const added = rows.filter((line) => line.mark === '+').length
  const removed = rows.filter((line) => line.mark === '-').length

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  useEffect(() => {
    let current = true
    setError('')
    projectRequest<Review>({ action: 'review', id: mission.id })
      .then((data) => {
        if (current) {
          setReview(data)
          select((prev) => (prev < data.files.length ? prev : 0))
        }
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : 'Unable to load changes.')
      })
    return () => {
      current = false
    }
  }, [mission.id, attempt, revision])

  async function decide(action: 'apply' | 'reject') {
    if (!review?.token || pending || ((error || review.workflowChanged) && action === 'apply')) return
    setPending(action)
    try {
      const { token } = review
      await projectRequest({ action, id: mission.id, token })
      close()
    } catch (err) {
      setPending(undefined)
      setError(err instanceof Error ? err.message : 'Unable to save this decision.')
    }
  }

  return (
    <dialog
      className="panel review-dialog"
      ref={dialog}
      aria-labelledby="review-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      onCancel={(event) => {
        event.preventDefault()
        if (!pending) close()
      }}
    >
      <div className="panel-head">
        <h2 id="review-title">
          <Icon name="code" size={22} />
          {live ? 'Live changes' : 'Review changes'}
        </h2>
        <button
          type="button"
          className="icon-btn"
          aria-label="Close review"
          disabled={!!pending}
          autoFocus
          onClick={close}
        >
          <Icon name="close" size={22} />
        </button>
      </div>
      <section className="review-summary">
        <strong>{project?.name ?? mission.title}</strong>
        {review && (absolute || !live) && <code dir="ltr">{review.path}</code>}
        {file && <PathMode absolute={absolute} select={setAbsolute} />}
        <div className={'review-tests ' + (result?.status === 'passed' ? 'verified' : 'caution')}>
          <strong>
            {result
              ? results[result.status]
              : live && project?.test !== 'none'
                ? 'Tests pending'
                : 'Tests not run'}
          </strong>
          {live && <span>The team is still working. You can approve edits after Atlas finishes.</span>}
          {result?.message && <p>{result.message}</p>}
        </div>
      </section>
      {!review && !error && (
        <p className="review-notice" role="status">
          Loading proposed edits…
        </p>
      )}
      {review && !file && <p className="review-notice">No proposed files to review.</p>}
      {review && file && (
        <>
          <div className="review-switcher">
            <select
              value={index}
              aria-label="Review file"
              onChange={(e) => {
                select(Number(e.target.value))
                expand(false)
              }}
            >
              {review.files.map((change, n) => (
                <option key={change.path} value={n}>
                  {n + 1} / {review.files.length} · {displayPath(review.path, change.path, absolute)}
                  {change.before === null ? ' (new)' : ''}
                </option>
              ))}
            </select>
            {file.before === null && <strong>New file</strong>}
            <span className="added" aria-label={added + ' lines added'}>
              +{added}
            </span>
            <span className="removed" aria-label={removed + ' lines removed'}>
              -{removed}
            </span>
            {compact.length < rows.length && (
              <button type="button" onClick={() => expand(!expanded)}>
                {expanded ? 'Show changes' : 'Show full file'}
              </button>
            )}
          </div>
          <div
            className="review-diff"
            key={file.path}
            tabIndex={0}
            role="region"
            aria-label={'Changes to ' + displayPath(review.path, file.path, absolute)}
          >
            <strong dir="ltr">{displayPath(review.path, file.path, absolute)}</strong>
            {!rows.length && <p className="review-notice">Empty file</p>}
            {(expanded ? rows : compact).map((row, n) =>
              typeof row === 'number' ? (
                <div key={n} className="review-gap">
                  {row} unchanged lines
                </div>
              ) : (
                <div
                  key={n}
                  className={
                    'review-line ' + (row.mark === '+' ? 'added' : row.mark === '-' ? 'removed' : '')
                  }
                >
                  <span aria-hidden="true">{row.old}</span>
                  <span aria-hidden="true">{row.next}</span>
                  <b>{row.mark}</b>
                  <code>
                    {row.text.replace(/\r?\n$/, '')}
                    {row.text.endsWith('\r\n') && <small>CRLF</small>}
                    {!row.text.endsWith('\n') && <small>No final newline</small>}
                  </code>
                </div>
              ),
            )}
          </div>
        </>
      )}
      {error && (
        <div className="review-notice" role="alert">
          {error}{' '}
          <button type="button" onClick={() => retry(attempt + 1)}>
            Refresh review
          </button>
        </div>
      )}
      {review?.workflowChanged && <div className="review-notice" role="alert">
        Project setup changed or is unavailable. Applying is blocked. Reject these edits and review the setup again.
      </div>}
      {!live && review?.token && file && (
        <footer className="review-actions">
          <p>
            {review.files.length === 1
              ? 'Your decision covers this file.'
              : 'Your decision covers all ' + review.files.length + ' files.'}
            {result && ['failed', 'error'].includes(result.status) && <strong> Tests did not pass.</strong>}
          </p>
          <button type="button" disabled={!!pending} className="control" onClick={() => decide('reject')}>
            {pending === 'reject' ? 'Rejecting…' : 'Reject changes'}
          </button>
          <button
            type="button"
            disabled={!!pending || !!error || review.workflowChanged}
            className="control approve"
            onClick={() => decide('apply')}
          >
            {pending === 'apply' ? 'Applying…' : 'Approve and apply'}
          </button>
        </footer>
      )}
    </dialog>
  )
}
