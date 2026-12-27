import type { Department } from './agent.ts'

export interface WorkflowHints {
  roles: Department[]
  rules: string[]
  tests: string[]
}

export interface ProjectWorkflow extends WorkflowHints {
  revision: string
  files: { name: string; status: 'detected' | 'skipped' }[]
  sources: { name: string; hints: WorkflowHints }[]
}

// Both the preview and the server combine the same fixed labels. The browser
// submits selected file names, never instruction text or model settings.
export function selectedHints(sources: ProjectWorkflow['sources'], names?: string[]): WorkflowHints {
  const selected = sources.filter(source => !names || names.includes(source.name))
  return {
    roles: [...new Set(selected.flatMap(s => s.hints.roles))],
    rules: [...new Set(selected.flatMap(s => s.hints.rules))],
    tests: [...new Set(selected.flatMap(s => s.hints.tests))],
  }
}

export interface WorkflowApproval {
  revision: string
  mode: 'default' | 'project'
  approved: true
  sources?: string[]
}

export const workflowNotes = [
  'AGENTS.md', 'AGENT.md', 'AGENTS.override.md', 'CLAUDE.md', 'GEMINI.md',
  '.claude/CLAUDE.md', '.github/copilot-instructions.md', '.cursorrules', '.windsurfrules',
]
export const workflowConfigs = [
  'opencode.json', 'opencode.jsonc', '.mcp.json', '.claude/settings.json', '.codex/config.toml',
]

const protectedNames = [...workflowNotes, ...workflowConfigs].map(name => name.toLowerCase())

// Discovery is root-scoped, but a nested directory's instructions also need protection.
export function isWorkflowFile(path: string) {
  const lower = path.replaceAll('\\', '/').toLowerCase()
  return protectedNames.some(name => lower === name || lower.endsWith('/' + name))
}
