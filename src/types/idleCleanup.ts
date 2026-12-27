export const maxIdleMinutes = 30 * 24 * 60
export type IdlePolicy = {
  enabled: boolean
  minutes: number
  scope: 'custom' | 'all'
}

export type IdleSnapshot = {
  policy: IdlePolicy
  checkedAt?: number
  paused: boolean
  candidates: { id: string; name: string; remainingSeconds: number }[]
  issue?: string
}
