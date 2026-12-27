export interface Revision {
  hash: string
  subject: string
  at: number
  parents: string[]
}
export interface BranchGraph {
  head: string
  refs: { name: string; hash: string; remote: boolean }[]
  commits: Revision[]
  rebases: { from?: string; onto?: string; to: string; at: number }[]
  limited: boolean
  reflog: boolean
}

export interface ProjectReview {
  workflow?: import('./projectWorkflow.ts').ProjectWorkflow
  name: string
  path: string
  token: string
  stack: string[]
  tree: { path: string; kind: 'directory' | 'file' }[]
  locations: { label: string; path: string }[]
  plugins: { name: string; version?: string; path: string; enabled?: boolean; kind?: 'MCP server' }[]
  repository?: {
    branch: string
    graph?: BranchGraph
    changes: { path: string; status: string }[]
    history: { hash: string; subject: string; at: number }[]
  }
  commands: { command: string; runsCode: boolean }[]
  truncated: boolean
  notes: string[]
}

export interface TerminalResult {
  command: string
  output: string
  exitCode: number
  durationMs: number
  truncated: boolean
}
