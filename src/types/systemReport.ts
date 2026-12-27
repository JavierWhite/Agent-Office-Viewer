export const systemInterval = 5_000
export const systemWindow = 5 * 60_000

export interface SystemSample {
  at: number
  cpu: number | null
  memory: number | null
  gpu: number | null
}

export interface SystemReport {
  samples: SystemSample[]
  memoryGiB: number | null
  revision: number
  started: number
}
