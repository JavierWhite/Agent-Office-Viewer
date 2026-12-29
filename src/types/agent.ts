export const departments = ['Dev', 'Management', 'Art', 'QA', 'Security Reviewer', 'Research'] as const
export const statuses = ['working', 'idle', 'waiting', 'error'] as const
export type Department = (typeof departments)[number]
export function teamClass(name: string) {
  return name.replaceAll(' ', '-')
}

export type AgentStatus = (typeof statuses)[number]
export const runtimeStatuses = [
  'queued', 'starting', 'running', 'waiting', 'completed', 'failed', 'cancelled', 'stale', 'unknown',
] as const
export type RuntimeStatus = (typeof runtimeStatuses)[number]
export type ModelType = 'local' | 'cloud' | 'unknown'
export type AgentGender = 'male' | 'female'
export const colorways = ['classic', 'ocean', 'wine', 'forest', 'sand'] as const
export type Colorway = (typeof colorways)[number]
export type Outfit = 'team' | 'suit' | 'dress' | 'summer' | 'studio' | 'cosplay'
export interface Wardrobe {
  outfit?: Outfit
  colorway?: Colorway
  beard?: boolean
}

export interface Agent extends Wardrobe {
  id: string
  name: string
  gender?: AgentGender
  department: Department
  model: string
  modelType: ModelType
  harness: string
  /** Started from the Codex or Claude desktop app. */
  desktop?: boolean
  skills: string[]
  status: AgentStatus
  runtimeStatus?: RuntimeStatus
  runtimeTask?: string
  parentAgentId?: string
  avatar?: number
  voice?: string
  chatting?: boolean
  visitLead?: string
  accent?: number
  role?: string
  rank?: 'ceo' | 'lead' | 'worker'
  tool?: string
  updatedAt?: number
}
export interface Filters {
  department: Department | 'all'
  modelType: ModelType | 'all'
  harness: string
  search: string
}
export const initialFilters: Filters = { department: 'all', modelType: 'all', harness: '', search: '' }

export function filterAgents(agents: Agent[], filters: Filters) {
  const query = filters.search.trim().toLowerCase()
  return agents.filter(
    (agent) =>
      (filters.department === 'all' || agent.department === filters.department) &&
      (filters.modelType === 'all' || agent.modelType === filters.modelType) &&
      (!filters.harness || agent.harness === filters.harness) &&
      (!query ||
        [
          agent.name,
          agent.department,
          agent.role ?? '',
          agent.tool ?? '',
          agent.model,
          agent.harness,
          ...agent.skills,
        ].some((value) => value.toLowerCase().includes(query))),
  )
}
