import { departments, runtimeStatuses, statuses, type Agent, type AgentStatus, type RuntimeStatus } from '../src/types/agent.ts'
import { displayTool, field, object, publicField, publicModel, taskReference } from './session.ts'

function publicId(value: unknown) {
  return publicField(value, /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i, 64)
}

function label(value: unknown) {
  return publicField(value, /^[\p{L}\p{N}]+(?:[ _-][\p{L}\p{N}]+){0,3}$/u, 40)
}

export function snapshot(value: unknown, mtime: number): Agent {
  const data = object(value)
  const id = publicId(data.id)
  const name = label(data.name)
  const harness = label(data.harness)
  const status = field(data.status) as AgentStatus
  const runtimeStatus = data.runtimeStatus as RuntimeStatus | undefined
  const parent = publicId(data.parentAgentId)
  const raw = (field(data.department) || 'Dev').toLowerCase().replaceAll(/[_-]/g, ' ')
  const department =
    departments.find((d) => d.toLowerCase() === raw) ?? (raw === 'security' ? 'Security Reviewer' : undefined)
  const modelType = data.modelType ?? 'unknown'
  const rank = data.rank
  if (
    !id ||
    !name ||
    !harness ||
    !statuses.includes(status) ||
    (runtimeStatus !== undefined && !runtimeStatuses.includes(runtimeStatus)) ||
    !department ||
    (rank !== undefined && rank !== 'ceo' && rank !== 'lead' && rank !== 'worker') ||
    (modelType !== 'unknown' && modelType !== 'local' && modelType !== 'cloud')
  )
    throw new Error('Invalid agent')
  return {
    id,
    name,
    harness,
    status,
    runtimeStatus,
    runtimeTask: taskReference(harness, data.runtimeTask),
    department,
    modelType,
    model: publicModel(data.model) || 'Unknown',
    rank,
    role: data.role === 'CEO / Orchestrator' ? data.role : label(data.role) || undefined,
    tool: displayTool(data.tool),
    parentAgentId: parent && parent !== id ? parent : undefined,
    updatedAt: mtime,
    skills: Array.isArray(data.skills)
      ? [...new Set(data.skills.map(label).filter(Boolean))].slice(0, 30)
      : [],
  }
}
