import { health, type Health } from '../engine/health'
import type { Service, ServiceType } from '../types/services'
import type { ConnectionState } from '../hooks/useServices'

// Development snapshots only. No registry, host discovery or network calls.
export function servicePreview(mode: string) {
  const state: ConnectionState = mode === 'loading' ? 'Loading' : mode === 'error' ? 'Unavailable'
    : mode === 'reconnecting' ? 'Reconnecting' : 'Live'
  const now = Date.now()
  const entries: [string, ServiceType, number, Health, string][] = [
    ['Model gateway', 'http', 11435, 'alive', ''],
    ['Render queue', 'tcp', 6638, 'unreachable', 'Connection refused'],
    ['Build cache', 'http', 3451, 'stale', ''],
    ['Preview API', 'https', 8464, 'unknown', 'HTTP 503'],
    ['Test runner', 'tcp', 9451, 'stopped', 'Manager confirmed a stop'],
    ['Asset indexer', 'http', 4328, 'terminated', 'Manager confirmed exit'],
  ]
  const rows = ['empty', 'loading', 'error'].includes(mode) ? [] : entries.map(([name,type,port,event,reason], i) => {
    const checkedAt = now - (mode === 'stale' || event === 'stale' ? 190000 : 4000 * (i + 1))
    const service: Service = {
      name, type, id: 'preview-' + i, version: 1, host: '127.0.0.1', path: type === 'tcp' ? '' : '/health',
      port, checkedAt, status: event === 'stale' ? 'alive' : event, paused: event === 'stale', reason,
      changedAt: checkedAt - 7200000, lastSuccess: !i ? checkedAt : checkedAt - 7300000,
      latency: 4 + 7 * i, stale: event === 'stale', checking: false,
    }
    return { service, status: health(service, state === 'Live', now) }
  })
  return { state, rows, problem: mode === 'error' ? 'Development preview of an unavailable server.' : '' }
}
