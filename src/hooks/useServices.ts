import { useEffect, useMemo, useState } from 'react'
import { health, healthLabels } from '../engine/health'
import type { AtlasController } from './useAtlas'
import type { ServiceAction } from '../types/services'

export type ConnectionState = 'Live' | 'Loading' | 'Reconnecting' | 'Unavailable' | 'Demo'

export function useServices(office: AtlasController, live: boolean) {
  const [now, tick] = useState(Date.now)
  const data = live ? office.services : undefined
  const state: ConnectionState = !live ? 'Demo'
    : office.connected ? !data || data.problem ? 'Unavailable' : 'Live'
    : office.failures >= 3 ? 'Unavailable' : office.failures || data ? 'Reconnecting' : 'Loading'
  useEffect(() => {
    if (state !== 'Live' || !data) return
    tick(Date.now())
    if (!data.services.some(s => s.checkedAt && !s.stale)) return
    const timer = window.setInterval(() => tick(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [data, state])
  // Age the last full snapshot even if the stream stops sending changes.
  const rows = useMemo(() => (data?.services ?? []).map(service => ({
    service, status: health(service, state === 'Live', now),
  })), [now, data, state])
  const lights = useMemo(() => rows.map(({service, status}) => ({
    name: service.name, state: healthLabels[status],
  })), [rows])
  return { rows, lights, state, problem: data?.problem || (office.connected && !data
    ? 'This server needs the updated monitoring backend. Restart Agent Office when ready.' : '') }
}

export async function changeService(action: ServiceAction) {
  try {
    const response = await fetch('/api/services', {
      method: 'POST', headers: { 'X-Agent-Office': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify(action), signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return String((await response.json()).error || 'Service change failed.')
  } catch {
    return 'No confirmation from the office. Check the service list before trying again.'
  }
}
