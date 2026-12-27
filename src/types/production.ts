export const checks = ['manifest', 'lint', 'types', 'tests', 'continuity', 'build', 'browser'] as const
export type CheckState = 'queued' | 'running' | 'passed' | 'failed' | 'cancelled'
export interface Check {
  name: (typeof checks)[number]
  state: CheckState
  updatedAt: number
}
export interface Run {
  id: string
  revision: string
  updatedAt: number
  state: Exclude<CheckState, 'queued'> | 'stale'
  steps: Check[]
}
export interface ProductionStatus {
  source: 'local'
  run: Run | null
  pr: { number: number; state: string; updatedAt: number } | null
}
