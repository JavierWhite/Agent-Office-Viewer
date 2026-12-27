import { useEffect, useState } from 'react'
import { openSession } from '../components/SessionChoices'
import { configureCrew } from '../data/crew'
import type { OfficeSession } from '../types/sessionOptions'

type Mode = 'live' | 'demo'
// Older office.mode values were written by the data-source picker, without startup consent.
const modeKey = 'office.setup.mode.v1'
const updatesKey = 'office.setup.updates'
const headers = { 'X-Agent-Office': '1' }

export interface LocalTools {
  tools: { name: string; available: boolean }[]
  models: string[]
  ollama: boolean
}

interface Release {
  version: string
  latest: string
  available: boolean
  url: string
}

interface Responses {
  detect: LocalTools
  connect: { connected: boolean }
  updates: Release
}

export async function setupRequest<Action extends keyof Responses>(action: Action): Promise<Responses[Action]> {
  const res = await fetch('/api/setup', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action }), signal: AbortSignal.timeout(10000), redirect: 'error',
  })
  if (!res.ok) throw Error('Setup unavailable')
  return res.json()
}

async function connect() {
  const result = await setupRequest('connect')
  if (result.connected !== true) throw Error('Connection declined')
  return openSession()
}

function savedMode(): Mode | undefined {
  const mode = localStorage.getItem(modeKey)
  return mode === 'demo' || mode === 'live' ? mode : undefined
}

const unavailable = 'Live needs the local Agent Office server. Start the app and try again, or use the demo.'

export function useSetup() {
  const [startup] = useState(() => ({ mode: savedMode(), updates: localStorage.getItem(updatesKey) === 'yes' }))
  const [saved, setSaved] = useState<Mode | undefined>(startup.mode)
  const [remember, setRemember] = useState(!!saved)
  const [updates, setUpdates] = useState(startup.updates)
  const [checking, setChecking] = useState(false)
  const [updateMessage, setUpdateMessage] = useState('')
  const [release, setRelease] = useState<Release>()
  const [version, setVersion] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(saved === 'live')
  const [session, setSession] = useState<OfficeSession | null | undefined>(saved === 'demo' ? null : undefined)

  async function checkUpdates() {
    setChecking(true)
    setRelease(undefined)
    setUpdateMessage('')
    try {
      const info = await setupRequest('updates')
      if (typeof info.latest !== 'string' || typeof info.available !== 'boolean') throw Error()
      if (info.available && !/^https:\/\/github\.com\/[\w-]+\/Agent-Office-Viewer\/releases\/tag\/v\d+\.\d+\.\d+$/.test(info.url)) throw Error()
      setRelease(info.available ? info : undefined)
      setUpdateMessage(info.available ? 'A new release is available.' : 'You have the latest release.')
    } catch {
      setUpdateMessage('Could not check GitHub. Check your connection and the local server.')
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    // Defer until mounted so a StrictMode replay cannot open two live sessions.
    const timer = window.setTimeout(() => {
      void fetch('/api/setup', { headers, cache: 'no-store', signal: AbortSignal.timeout(4000), redirect: 'error' })
        .then(res => res.ok ? res.json() : null)
        .then(info => { if (typeof info?.version === 'string') setVersion(info.version) })
        .catch(() => { /* A static demo has no server. */ })
      if (startup.updates) void checkUpdates()
      if (startup.mode === 'live') {
        void connect().then(setSession).catch(() => setError(unavailable)).finally(() => setBusy(false))
      }
    }, 0)
    return () => window.clearTimeout(timer)
  }, [startup])

  function forget() {
    localStorage.removeItem(modeKey)
    setSaved(undefined)
    setRemember(false)
  }

  function notify(enabled: boolean) {
    if (enabled) localStorage.setItem(updatesKey, 'yes')
    else localStorage.removeItem(updatesKey)
    setUpdates(enabled)
  }

  async function enter(mode: Mode, save = remember) {
    setBusy(true)
    setError('')
    try {
      const next = mode === 'live' ? await connect() : null
      if (save) {
        localStorage.setItem(modeKey, mode)
        setSaved(mode)
      } else forget()
      if (!next) configureCrew({ additions: [], removed: [] })
      setSession(next)
    } catch {
      setError(unavailable)
    } finally {
      setBusy(false)
    }
  }

  function open() {
    setRemember(!!saved)
    setError('')
    setSession(undefined)
  }

  return {
    saved, remember, setRemember, forget, updates, notify, checking, checkUpdates, updateMessage,
    release, dismiss: () => setRelease(undefined), session, version, error, busy, enter, open,
  }
}

export type SetupState = ReturnType<typeof useSetup>
