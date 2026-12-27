import type { Agent, AgentStatus, Department } from '../types/agent.ts'

const engines = [
  ['Codex', 'GPT-5.4'],
  ['Claude Code', 'Claude Sonnet 4.6'],
  ['OpenCode', 'Qwen3-Coder'],
  ['Claude Code', 'Claude Opus 4.6'],
  ['OpenCode', 'Gemma 3'],
  ['Codex', 'GPT-5.3-Codex'],
]
function sample(
  avatar: number,
  name: string,
  department: Department,
  role: string,
  manager: string | undefined,
  engine: number,
  status: AgentStatus,
  tool: string,
  skills: string[],
): Agent {
  const [harness, model] = engines[engine]
  return {
    id: name.toLowerCase(),
    name,
    avatar,
    department,
    role,
    rank: !manager ? 'ceo' : manager === 'atlas' ? 'lead' : 'worker',
    parentAgentId: manager,
    harness,
    model,
    status,
    tool,
    skills,
    modelType: harness === 'OpenCode' ? 'local' : 'cloud',
  }
}
export const sampleAgents = [
  sample(24, 'Atlas', 'Management', 'CEO / Orchestrator', undefined, 3, 'working', 'Mission Control', [
    'Delegation',
    'Strategy',
    'Planning',
  ]),
  sample(0, 'Forge', 'Dev', 'Dev Lead', 'atlas', 0, 'working', 'UE5', ['Architecture', 'C++', 'APIs']),
  sample(1, 'Nova', 'Dev', 'Frontend Dev', 'forge', 1, 'working', 'VS Code', ['React', 'CSS', 'UI']),
  sample(2, 'Byte', 'Dev', 'Backend Dev', 'forge', 2, 'working', 'Terminal', ['APIs', 'Testing']),
  sample(3, 'Flux', 'Dev', 'Build Engineer', 'forge', 5, 'error', 'CI', ['Builds', 'CI/CD']),
  sample(8, 'Pixel', 'Art', 'Art Lead', 'atlas', 4, 'working', 'Blender', ['Art direction', 'Illustration']),
  sample(9, 'Luna', 'Art', 'Concept Artist', 'pixel', 1, 'working', 'Krita', ['Concept art', 'Painting']),
  sample(10, 'Iris', 'Art', 'Sprite Artist', 'pixel', 0, 'waiting', 'Aseprite', ['Sprites', 'Animation']),
  sample(11, 'Milo', 'Art', '3D Artist', 'pixel', 2, 'working', 'Blender', ['Modeling', 'Rigging']),
  sample(4, 'Helm', 'Management', 'Management Lead', 'atlas', 3, 'working', 'Roadmap', [
    'Planning',
    'Coordination',
  ]),
  sample(5, 'Echo', 'Management', 'PM Agent', 'helm', 4, 'working', 'Jira', ['Scheduling', 'Reports']),
  sample(6, 'Scout', 'Management', 'QA / DevOps Agent', 'helm', 0, 'working', 'CI', [
    'Releases',
    'Pipelines',
  ]),
  sample(7, 'Pip', 'Management', 'Coordinator', 'helm', 1, 'idle', 'Calendar', ['Scheduling', 'Logistics']),
  sample(12, 'Fern', 'QA', 'QA Lead', 'atlas', 1, 'working', 'Playwright', ['Test planning', 'Regression']),
  sample(13, 'Dash', 'QA', 'Accessibility Tester', 'fern', 0, 'waiting', 'Browser', [
    'UI tests',
    'Accessibility',
  ]),
  sample(14, 'Ruby', 'QA', 'Automation Engineer', 'fern', 2, 'working', 'UE5', ['Automation', 'Load tests']),
  sample(15, 'Kit', 'QA', 'Game Tester', 'fern', 5, 'idle', 'UE5', ['Reproduction', 'Triage']),
  sample(16, 'Reef', 'Security Reviewer', 'Security Lead', 'atlas', 4, 'working', 'Audit', [
    'Security review',
    'Permissions',
  ]),
  sample(17, 'Aegis', 'Security Reviewer', 'Privacy Reviewer', 'reef', 3, 'working', 'Audit', [
    'Data privacy',
    'Audits',
  ]),
  sample(18, 'Finn', 'Security Reviewer', 'Policy Reviewer', 'reef', 0, 'idle', 'Terminal', [
    'Dependencies',
    'Policy review',
  ]),
  sample(19, 'Tide', 'Security Reviewer', 'Config Reviewer', 'reef', 1, 'error', 'VS Code', [
    'Configuration',
    'Compliance',
  ]),
  sample(20, 'Lyra', 'Research', 'Research Lead', 'atlas', 0, 'working', 'Jupyter', [
    'Experiments',
    'Benchmarking',
  ]),
  sample(21, 'Cosmo', 'Research', 'Data Scientist', 'lyra', 4, 'idle', 'Jupyter', ['Analysis', 'Datasets']),
  sample(22, 'Orion', 'Research', 'Researcher', 'lyra', 3, 'working', 'Browser', [
    'Literature review',
    'Synthesis',
  ]),
  sample(23, 'Vega', 'Research', 'Prototyper', 'lyra', 2, 'waiting', 'Blender', [
    'Evaluation',
    'Prototyping',
  ]),
]
