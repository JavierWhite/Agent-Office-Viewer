export const periods = { hour: 1, day: 24, week: 168, month: 720 }
export type Period = keyof typeof periods
export interface Tokens {
  // Input includes all cache hits and writes. Output includes reasoning.
  input: number
  cached: number
  written: number
  output: number
  reasoning: number
}
export interface UsageEvent extends Tokens {
  at: number
  harness: string
  model: string
  local: boolean
  /** Recorded by a desktop app that shares its log folder with the command line tool. */
  desktop?: boolean
  cost?: number
}
export interface ModelUsage extends Tokens {
  model: string
  harness: string
  local: boolean
  last: number
  records: number
  priced: number
  /** Tokens recorded from the desktop app. Included in the totals. */
  desktop: number
  cost: number
  unpriced: Tokens
}
export interface Allowance {
  pool: string
  plan?: string
  minutes: number
  remaining: number
  reset: number
  at: number
  credits?: number
  blocked?: boolean
}
export interface UsageReport {
  at: number
  allowances: Allowance[]
  notes: string[]
  periods: Record<Period, ModelUsage[]>
}
