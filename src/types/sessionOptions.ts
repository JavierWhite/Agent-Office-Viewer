export interface SessionOptions {
  history: boolean
  metrics: boolean
  system: boolean
  efficientLeads: boolean
  remember: boolean
}

export interface OfficeSession extends SessionOptions {
  warning?: string
  revision: number
  started: number
}

export const sessionDefaults: SessionOptions = {
  history: false, metrics: false, system: false, efficientLeads: true, remember: false,
}
