import { serviceStaleAfter, type Service } from '../types/services.ts'

export const healthLabels = {
  alive: 'Alive',
  unreachable: 'Unreachable',
  unknown: 'Unknown',
  stopped: 'Stopped',
  terminated: 'Terminated',
  stale: 'Stale',
} as const
export type Health = keyof typeof healthLabels

export function health(service: Service, connected: boolean, now: number): Health {
  if (!service.checkedAt) return 'unknown'
  if (!connected || service.stale || now - service.checkedAt >= serviceStaleAfter || service.checkedAt > now + 5000)
    return 'stale'
  return service.status
}
