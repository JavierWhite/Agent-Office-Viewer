import { useEffect, useRef, useState } from 'react'
import type { OfficeWindow } from '../hooks/useOfficeWindow'
import { Icon } from './Icon'
import './sessionChoices.css'

export function CloseOffice({ stop, close }: { stop: OfficeWindow['stop']; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [working, setWorking] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  async function confirm() {
    if (sending) return
    setSending(true)
    setError('')
    try {
      if (await stop(working)) setWorking(true)
    } catch {
      setWorking(false)
      setError(working ? 'Could not confirm the stop. Review the request again.' :
        'Could not reach the local server. It may already be stopped.')
    }
    setSending(false)
  }
  return (
    <dialog ref={ref} className="panel session-dialog" aria-labelledby="close-office-title"
      onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation() }}
      onCancel={e => { e.preventDefault(); if (!sending) close() }}>
      <div className="panel-head">
        <h2 id="close-office-title">{working ? 'Work is still in progress' : 'Close Agent Office?'}</h2>
        <button type="button" aria-label="Keep Agent Office open" disabled={sending} onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      <div className="session-body">
        {working ? <>
          <p>A task, chat, vote or review is not finished. Stopping now interrupts it, and unsaved progress may be lost.</p>
          <p>To let it finish, keep the office open. You can also close every Agent Office tab. The server then stops by itself once the work is done.</p>
        </> : <p>This stops the local server and any helpers it started, in every open tab. Reports you did not choose to save end with this session.</p>}
        {error && <p role="alert">{error}</p>}
        <div className="session-actions">
          <button type="button" autoFocus disabled={sending} onClick={close}>Keep open</button>
          <button type="button" className="control" disabled={sending} onClick={() => void confirm()}>
            {sending ? 'Stopping…' : working ? 'Stop anyway' : 'Stop and close'}
          </button>
        </div>
      </div>
    </dialog>
  )
}
