import { useEffect, useRef, useState } from 'react'
import { serviceEndpoint } from '../engine/serviceEndpoint'
import {
  maxScanTargets, maxServiceName, maxServicePath, serviceInterval, serviceTimeout, validateService,
  type Service, type ServiceAction, type ServiceType,
} from '../types/services'
import { Icon } from './Icon'
import './serviceDialogs.css'

export type ServiceDialog =
  | { kind: 'add' }
  | { kind: 'edit' | 'delete' | 'start'; service: Service }
  | { kind: 'scan'; targets: Service[] }

interface Props {
  dialog: ServiceDialog
  close: () => void
  submit: (action: ServiceAction) => Promise<string | undefined>
}

const labels = {
  add: ['Register service', 'Register', 'Registering…', 'plus'],
  edit: ['Edit service', 'Save changes', 'Saving…', 'gear'],
  start: ['Start monitoring?', 'Start monitoring', 'Starting…', 'play'],
  scan: ['Scan selected services?', 'Confirm scan', 'Scanning…', 'search'],
  delete: ['Remove monitor?', 'Remove monitor', 'Removing…', 'minus'],
} as const

function target({ id, version }: Service) {
  return { id, version }
}

export function ServiceDialogs({ dialog, close, submit }: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const alert = useRef<HTMLParagraphElement>(null)
  const { kind } = dialog
  const [title, button, progress, icon] = labels[kind]
  const editing = kind === 'add' || kind === 'edit'
  const service = 'service' in dialog ? dialog.service : undefined
  const targets = dialog.kind === 'scan' ? dialog.targets : service ? [service] : []
  const [type, setType] = useState<ServiceType>(service?.type ?? 'http')
  const [byUrl, setByUrl] = useState(false)
  const [host, setHost] = useState(service?.host ?? '127.0.0.1')
  const [port, setPort] = useState(String(service?.port ?? ''))
  const [path, setPath] = useState(service?.path ?? '')
  const [url, setUrl] = useState(service ? serviceEndpoint(service) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = modal.current!
    element.showModal()
    element.querySelector<HTMLElement>('[data-initial-focus]')?.focus()
    return () => element.close()
  }, [])
  useEffect(() => {
    if (error) alert.current?.focus()
  }, [error])

  function endpoint(name: string) {
    return validateService(byUrl ? { name, type, url: url.trim() }
      : { name, type, host, port: Number(port), path: type === 'tcp' ? '' : path.trim() })
  }

  function switchAddress(next: boolean) {
    if (next === byUrl) return
    const current = endpoint('Local service')
    if (typeof current !== 'string') {
      if (next) setUrl(serviceEndpoint(current))
      else {
        setHost(current.host)
        setPort(String(current.port))
        setPath(current.path)
      }
    }
    setByUrl(next)
    setError('')
  }

  async function save(form: HTMLFormElement) {
    if (busy) return
    let action: ServiceAction
    if (dialog.kind === 'add' || dialog.kind === 'edit') {
      const input = endpoint(String(new FormData(form).get('name') ?? ''))
      if (typeof input === 'string') return setError(input)
      action = dialog.kind === 'add' ? { action: 'add', input }
        : { action: 'edit', ...target(dialog.service), input }
    } else if (dialog.kind === 'delete') {
      action = { action: 'delete', ...target(dialog.service) }
    } else {
      if (!targets.length || targets.length > maxScanTargets || new Set(targets.map((s) => s.id)).size !== targets.length)
        return setError('Select 1 to ' + maxScanTargets + ' different local services.')
      for (const { name, type, host, port, path } of targets) {
        const checked = validateService({ name, type, host, port, path })
        if (typeof checked === 'string') return setError(checked)
      }
      action = dialog.kind === 'scan' ? { action: 'scan', targets: targets.map(target), confirmed: true }
        : { action: 'start', ...target(dialog.service), confirmed: true }
    }
    setBusy(true)
    setError('')
    try {
      const message = await submit(action)
      if (message === undefined) close()
      else setError(message || 'The local server could not complete the request.')
    } catch {
      setError('Could not reach the local office server. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog className="panel service-dialog" ref={modal} aria-labelledby="service-dialog-title"
      aria-describedby="service-dialog-note"
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() }}
      onCancel={(e) => { e.preventDefault(); if (!busy) close() }}>
      <div className="panel-head">
        <h2 id="service-dialog-title"><Icon name={icon} size={21} />{title}</h2>
        <button type="button" className="icon-btn" aria-label="Close dialog" disabled={busy} onClick={close}>
          <Icon name="close" size={21} />
        </button>
      </div>
      <form autoComplete="off" aria-busy={busy} onSubmit={(e) => {
        e.preventDefault()
        void save(e.currentTarget)
      }}>
        {editing ? (
          <fieldset className="service-dialog-body" disabled={busy} onChange={() => setError('')}>
            <div className="service-dialog-row">
              <label>Service name
                <input name="name" required data-initial-focus maxLength={maxServiceName}
                  defaultValue={service?.name} placeholder="Local API" />
              </label>
              <label>Type
                <select name="type" value={type} onChange={(e) => setType(e.target.value as ServiceType)}>
                  <option value="http">HTTP</option>
                  <option value="https">HTTPS</option>
                  <option value="tcp">TCP</option>
                </select>
              </label>
            </div>
            <div className="service-address-mode" role="group" aria-label="Address format">
              <button type="button" aria-pressed={!byUrl} onClick={() => switchAddress(false)}>Host and port</button>
              <button type="button" aria-pressed={byUrl} onClick={() => switchAddress(true)}>Full URL</button>
            </div>
            {byUrl ? (
              <label>Service URL
                <input name="url" type="url" dir="ltr" required spellCheck={false} autoCapitalize="none"
                  placeholder={type + '://localhost:3000' + (type === 'tcp' ? '' : '/health')} value={url}
                  onChange={(e) => {
                    const value = e.target.value
                    setUrl(value)
                    const scheme = value.split('://')[0]
                    if (scheme === 'http' || scheme === 'https' || scheme === 'tcp') setType(scheme)
                  }} />
                <small>Use 127.0.0.1, localhost or [::1]. Leave out credentials, queries and fragments.</small>
              </label>
            ) : (
              <>
                <div className="service-dialog-row">
                  <label>Local host
                    <select name="host" value={host} onChange={(e) => setHost(e.target.value)}>
                      <option>127.0.0.1</option>
                      <option>localhost</option>
                      <option>[::1]</option>
                    </select>
                  </label>
                  <label>Port
                    <input name="port" required inputMode="numeric" pattern="[0-9]{1,5}" title="Enter a port from 1 to 65535"
                      placeholder="3000" value={port} onChange={(e) => setPort(e.target.value)} />
                  </label>
                </div>
                {type !== 'tcp' && <label>Health path (optional)
                  <input name="path" dir="ltr" maxLength={maxServicePath} placeholder="/" value={path}
                    spellCheck={false} autoCapitalize="none" onChange={(e) => setPath(e.target.value)} />
                </label>}
              </>
            )}
            <p id="service-dialog-note">{kind === 'add' ? 'New monitors start paused. You choose when checks begin.'
              : 'Saving pauses checks. Changing the endpoint clears its previous results.'}</p>
          </fieldset>
        ) : (
          <div className="service-dialog-body">
            <p id="service-dialog-note">
              {kind === 'delete' ? 'This removes the monitor and its saved results. The service keeps running.'
                : kind === 'start' ? 'The local office server will check this endpoint now and every ' +
                  serviceInterval / 1000 + ' seconds until you pause monitoring.'
                  : 'The local office server will check each selected endpoint once. Paused monitors stay paused.'}
            </p>
            <ul className="service-dialog-targets">
              {targets.map((s) => (
                <li key={s.id}>
                  <strong>{s.name}</strong>
                  <span>{s.type.toUpperCase()}{kind !== 'delete' && (s.type === 'tcp' ? ' connect' : ' GET')}</span>
                  <code dir="ltr">{serviceEndpoint(s)}</code>
                </li>
              ))}
            </ul>
            {kind !== 'delete' && <p>Only check local services you’re authorized to monitor. No credentials are sent or redirects followed. Each check times out after {serviceTimeout / 1000} seconds.</p>}
          </div>
        )}
        {error && <p className="service-dialog-error" role="alert" ref={alert} tabIndex={-1}>{error}</p>}
        <footer>
          <button type="button" className="control" data-initial-focus={!editing || undefined}
            onClick={close} disabled={busy}>Cancel</button>
          <button type="submit" className={'control ' + (kind === 'delete' ? 'remove-monitor' : 'confirm-monitor')}
            disabled={busy}>{busy ? progress : button}</button>
        </footer>
      </form>
    </dialog>
  )
}
