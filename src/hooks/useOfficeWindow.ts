import { useCallback, useEffect, useRef, useState } from 'react'

const key = 'office.tab'
const every = 20_000

interface WindowRequest {
  action: 'open' | 'closing' | 'stop'
  previous?: string
  resume?: boolean
  force?: boolean
  confirmation?: string
}

// A refreshed or unloaded tab replaces its earlier self. A duplicated tab
// copies session storage too, but its original is still open.
function replaced() {
  const previous = sessionStorage.getItem(key) ?? undefined
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  const discarded = 'wasDiscarded' in document && document.wasDiscarded === true
  return discarded || entry?.type === 'reload' ? previous : undefined
}

// Tell the local server which pages are open, so it can stop after the last
// one closes. Static hosting and the development server have no such endpoint.
export function useOfficeWindow() {
  const [closed, setClosed] = useState(false)
  const active = useRef(false)
  const id = useRef('')
  const confirmation = useRef<string | undefined>(undefined)

  const send = useCallback((body: WindowRequest, keepalive = false) => fetch('/api/window', {
    method: 'POST', headers: { 'X-Agent-Office': '1', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, id: id.current }), redirect: 'error', keepalive,
    ...(!keepalive && { signal: AbortSignal.timeout(5000) }),
  }), [])

  useEffect(() => {
    if (closed) return
    let interval: number | undefined
    async function open(extra: Partial<WindowRequest> = {}) {
      try {
        const res = await send({ action: 'open', ...extra })
        active.current = res.ok
        if (res.status === 409 && (await res.json())?.stopping === true) setClosed(true)
        return res.ok
      } catch {
        // Without a server there is nothing left to warn about.
        active.current = false
        return false
      }
    }
    // Defer until mounted so a StrictMode replay registers one page only.
    const timer = window.setTimeout(() => {
      id.current ||= crypto.randomUUID()
      const previous = replaced()
      void open(previous && previous !== id.current ? { previous } : {}).then(ok => {
        if (!ok) return
        sessionStorage.setItem(key, id.current)
        interval = window.setInterval(() => void open(), every)
      })
    }, 0)
    function warn(event: BeforeUnloadEvent) {
      if (!active.current) return
      // Browsers show their own wording here and ignore custom text.
      event.preventDefault()
      event.returnValue = true
    }
    function leave() {
      if (active.current) void send({ action: 'closing' }, true).catch(() => {})
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) void open({ resume: true })
    }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    return () => {
      window.clearTimeout(timer)
      window.clearInterval(interval)
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', restore)
    }
  }, [closed, send])

  // Resolves to true when the server needs confirmation to interrupt work.
  const stop = useCallback(async (force: boolean) => {
    const challenge = confirmation.current
    confirmation.current = undefined
    const res = await send({ action: 'stop', force, confirmation: force ? challenge : undefined })
    if (res.status === 409) {
      const reply = await res.json()
      if (reply?.busy === true && typeof reply.confirmation === 'string') {
        confirmation.current = reply.confirmation
        return true
      }
      if (force && reply?.stopping !== true) throw Error('Confirmation expired. Start again.')
      if (reply?.stopping !== true) throw Error('Unavailable')
    } else if (!res.ok) throw Error('Unavailable')
    active.current = false
    setClosed(true)
    return false
  }, [send])

  return { closed, stop }
}

export type OfficeWindow = ReturnType<typeof useOfficeWindow>
