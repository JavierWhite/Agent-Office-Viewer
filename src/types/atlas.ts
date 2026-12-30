import type { Agent } from './agent.ts'

export const localModel = 'qwen3.5:latest'
export const managerModel = 'gpt-6-astra'
export const localModels: readonly string[] = [localModel, 'gemma4:latest', 'qwen3-coder:30b', 'qwen3.6:35b', 'qwen3.6:latest']
export interface Allocation {
  model: string
  effort: 'low' | 'medium' | 'high'
}
export const tools = ['Codex', 'Claude Code', 'OpenCode'] as const
export type Harness = (typeof tools)[number]
export type LocalPhase = 'starting' | 'loading' | 'generating' | 'cleanup'
export interface LocalRun {
  missionId: string
  agentId: string
  harness: Harness | 'Ollama'
  model: string
  phase: LocalPhase
  started: number
  phaseStarted: number
}
export interface Specialist {
  id: string
  name: string
  role: string
  lead: string
  harness: Harness
}
export interface Roster {
  additions: Specialist[]
  removed: string[]
  profiles?: Record<string, AgentProfile>
  access?: Record<string, import('./agentTools.ts').ToolId[]>
}
export interface AgentProfile {
  role: string
  skills: string[]
  harness: Harness
  deployment: 'auto' | 'local' | 'cloud'
  model: string
}
export type TeamTidy = { action: 'tidy' | 'untidy'; ids: string[] }
export type RosterChange =
  | ({ action: 'add' } & Omit<Specialist, 'id'>)
  | { action: 'remove' | 'restore'; id: string }
  | { action: 'profile'; id: string; profile: AgentProfile | null; expected: AgentProfile | null }
export type MissionStatus =
  | 'running'
  | 'done'
  | 'cancelled'
  | 'failed'
  | 'blocked'
  | 'review'
  | 'applied'
  | 'rejected'
export interface ProjectInfo {
  path: string
  tests: { id: string; label: string }[]
}
export interface ProjectSpec {
  path: string
  test: string
  owners?: Record<string, string>
}
export interface Change {
  path: string
  before: string | null
  after: string
}
export interface Review {
  workflowRevision?: string
  workflowChanged?: boolean
  path: string
  token: string
  files: Change[]
}
export interface TestResult {
  status: 'passed' | 'failed' | 'empty' | 'error'
  message: string
}
export interface Update {
  at: number
  by: string
  kind:
    | 'start'
    | 'assign'
    | 'chat'
    | 'work'
    | 'result'
    | 'issue'
    | 'stop'
    | 'file'
    | 'test'
    | 'review'
    | 'swarm'
    | 'handoff'
  text: string
  path?: string
  to?: string
  // Explicit outcome for the sender’s turn, never evidence that a recipient ran.
  turn?: 'completed' | 'waiting' | 'failed'
}
export interface Mission {
  id: string
  title: string
  started: number
  ended?: number
  status: MissionStatus
  events: Update[]
  active?: string
  meeting?: string[]
  checkIn?: { manager: string; lead: string }
  ownerIds?: string[]
  swarm?: 'available' | 'requested' | 'active'
  parallel?: string[]
  allocations?: Record<string, Allocation>
  project?: { name: string; count: number; test: string; result?: TestResult }
}
export interface OfficeState {
  session?: import('./sessionOptions.ts').OfficeSession
  localRuns?: LocalRun[]
  retryableTask?: string
  toolAccess?: import('./agentTools.ts').ToolSnapshot
  idleCleanup?: import('./idleCleanup.ts').IdleSnapshot
  profileEditing?: boolean
  installedModels?: string[]
  services?: import('./services.ts').ServiceSnapshot
  agents?: Agent[]
  archived?: Pick<Mission, 'id' | 'title' | 'started' | 'status'>[]
  roster?: Roster
  missions: Mission[]
  chatAgent?: string
  vote?: StaffingVote
  ready: boolean
  problem?: string
}
export interface Recommendation {
  choice: 'keep' | 'remove'
  reason: string
}
export interface Ballot extends Recommendation {
  by: string
}
export interface StaffingVote {
  id: string
  by: string
  priority: string
  status: 'running' | 'pending' | 'approved' | 'rejected' | 'retained' | 'cancelled' | 'failed'
  started: number
  active?: string
  nominee?: string
  reason?: string
  ballots: Ballot[]
  decision?: Recommendation
  problem?: string
}
export type VoteAction =
  | { action: 'start'; by: string; priority: string }
  | { action: 'cancel' | 'approve' | 'reject'; id: string }
