export const agentTools = [
  { id: 'team-capacity', name: 'Team capacity', kind: 'Plugin',
    description: 'Summarizes the current specialist count for each team.' },
  { id: 'task-review', name: 'Review guide', kind: 'Plugin',
    description: 'Checks the brief for testing, accessibility and rollout requirements.' },
  { id: 'office-utils', name: 'Office utilities', kind: 'MCP',
    description: 'Supplies UTC time or a QA checklist through a local stdio server.' },
  { id: 'office_portraits', name: 'office_portraits', kind: 'MCP',
    description: 'Connect and discover the portrait tool only. Generation requires separate approval.' },
] as const

export type ToolId = (typeof agentTools)[number]['id']
export const isToolId = (value: unknown): value is ToolId => value !== 'office_portraits' && agentTools.some(t => t.id === value)
export type ToolAction = {
  id: string
  tool: ToolId
  action: 'enable' | 'disable' | 'check' | 'retry'
}
export interface ToolStatus {
  id: string
  tool: ToolId
  state: 'ready' | 'connecting' | 'connected' | 'disconnected'
  since: number
  uses: number
  checking: boolean
  executing: number
  inUse: number
  checkedAt?: number
  usedAt?: number
  operation?: string
}
export interface ToolEvent {
  id: string
  tool: ToolId
  at: number
  event: 'enabled' | 'connected' | 'disconnected' | 'disabled' | 'checked' | 'used' | 'suspended'
}
export interface ToolSnapshot {
  states: ToolStatus[]
  events: ToolEvent[]
  started: number
}
