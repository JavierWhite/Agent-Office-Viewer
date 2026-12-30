import { containsPrivateText } from './publicText.ts'
import { createHash } from 'node:crypto'
import type { Agent, AgentStatus, Department, ModelType, RuntimeStatus } from '../src/types/agent.ts'

export type RecordData = Record<string, unknown>
export function object(value: unknown): RecordData {
  return value && typeof value === 'object' ? (value as RecordData) : {}
}
export function field(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 96) : ''
}
export function parse(line: string) {
  try {
    return object(JSON.parse(line))
  } catch {
    return {}
  }
}

export type LogHarness = 'Codex' | 'Claude Code' | 'Claude Desktop'
interface Session {
  id: string
  parent?: string
  harness: LogHarness | 'OpenCode'
  desktop?: boolean
  runtimeStatus: RuntimeStatus
  taskId?: string
  nickname?: string
  updatedAt: number
  role?: string
  tool?: string
  model?: string
  provider?: string
}

const displayStatus: Record<RuntimeStatus, AgentStatus> = {
  queued: 'waiting', starting: 'working', running: 'working', waiting: 'waiting',
  completed: 'idle', failed: 'error', cancelled: 'idle', stale: 'idle', unknown: 'idle',
}
export const activeWindow = 120000

// Re-evaluate cached observations on every poll. Inactivity cannot prove success.
export function observedAgent(agent: Agent, now: number): Agent {
  const expired = agent.updatedAt !== undefined && now - agent.updatedAt > activeWindow
  // Legacy snapshots control the office display only. A runtime report is opt-in.
  if (agent.runtimeStatus === undefined)
    return expired ? { ...agent, status: 'idle', runtimeStatus: 'stale', tool: undefined }
      : { ...agent, runtimeStatus: 'unknown' }
  let runtimeStatus = agent.runtimeStatus
  const active = displayStatus[runtimeStatus]
  if (expired && (active === 'working' || active === 'waiting')) runtimeStatus = 'stale'
  return { ...agent, runtimeStatus, status: displayStatus[runtimeStatus] }
}

function opaqueId(harness: string, id: string) {
  return createHash('sha256').update(harness + ':' + id).digest('hex').slice(0, 16)
}

export function taskReference(harness: string, id: unknown) {
  if (typeof id !== 'string' || !/^[\w.:-]{1,128}$/.test(id)) return
  return 'Task ' + opaqueId(harness + ':task', id).slice(0, 8)
}

// Validate the entire source field before displaying it. Slicing first can
// turn a pasted credential or command into an apparently valid label.
const sensitive = /password|passwd|secret|token|credential|private|authorization|bearer|api[-_ ]?key|access[-_ ]?key|prompt|transcript|argv|tool[-_ ]?(?:call|arg)/i
const credential = /(?:^|[-_ ])(?:sk[-_]|gh[pousr]_|github_pat_|glpat-|AKIA|ASIA[A-Z0-9]{16}|AIza|eyJ|xox[baprs]-|hf_|npm_|pk_live_|rk_live_)|[a-z0-9]{24}/i
const command = /^(?:bash|sh|zsh|cmd|powershell|pwsh|curl|wget|echo|cat|type|rm|del|ls|dir|cd|cp|mv|sudo|git|node|npx|npm|pnpm|yarn|python\d*|pip|docker|ssh|scp|env|export|set|invoke-\w+|get-\w+|remove-\w+) /i

export function publicField(value: unknown, shape: RegExp, limit: number) {
  if (typeof value !== 'string' || value.length > limit || !shape.test(value) ||
      sensitive.test(value) || credential.test(value) || command.test(value) || containsPrivateText(value)) return ''
  return value
}

export function publicModel(value: unknown) {
  // Model IDs may include a version number or local size/quantization tag.
  // A generic path or user:password pair is never a display model.
  const shape = /^[a-z0-9][a-z0-9_-]*(?:\.\d+[a-z0-9_-]*)*(?::(?:latest|\d+[bmk]|q\d+|fp\d+)(?:[-_][a-z0-9]+)*)?$/i
  return publicField(value, shape, 80)
}

function nickname(value: unknown) {
  // Only a dedicated runtime nickname may supply a person's name. Exclude
  // paths, free text, arbitrary labels, and task names.
  return publicField(value, /^\p{Lu}\p{Ll}+$/u, 24) || undefined
}

function codexOutcome(type: unknown, data: RecordData): RuntimeStatus | undefined {
  if (type === 'error' || type === 'task_failed' || type === 'turn_failed') return 'failed'
  if (typeof type !== 'string' || !/^(task|turn)_(completed?|aborted|cancelled|canceled)$/.test(type)) return
  const status = field(data.status)
  if (!type.includes('complete') || /^(cancelled|canceled|aborted)$/.test(status)) return 'cancelled'
  if (data.error || status === 'failed' || status === 'error') return 'failed'
  return !status || /^(completed|complete|success|succeeded)$/.test(status) ? 'completed' : 'unknown'
}

// Only controlled job titles cross the feed boundary. Task names and native
// paths can include private project details and must stay inside this adapter.
function artJob(value: string) {
  const role = value.toLowerCase().replace(/[_-]/g, ' ')
  if (/^(?:art|cast|nova) lead$/.test(role)) return 'Art lead'
  if (/^(?:nova|cast|art) (?:tech|web|rig|rigging|materials|animation)$|^technical artist$/.test(role))
    return 'Technical artist'
  if (/^(?:nova|cast|art) (?:tresses|hair|locks)$|^hair artist$/.test(role)) return 'Hair artist'
  if (/^(?:nova|cast|art) (?:couture|tailoring|wardrobe|costume)$|^costume artist$/.test(role))
    return 'Costume artist'
  if (/^(?:nova|cast|art) (?:sculpt|design|revision|review|model|face|body)$|^character artist$/.test(role))
    return 'Character artist'
}

function deployment(model: string, provider: string): ModelType {
  if (/^(ollama|lmstudio|lm-studio|llamacpp|local)$/i.test(provider)) return 'local'
  if (/^(openai|anthropic|azure|google|openrouter|opencode|bedrock)$/i.test(provider)) return 'cloud'
  if (!provider && /^(gpt-|claude-|o[134]-|gemini-)/i.test(model)) return 'cloud'
  return 'unknown'
}
export function departmentForRole(role = ''): Department {
  const team = role.toLowerCase().replace(/[_-]/g, ' ')
  if (artJob(team)) return 'Art'
  if (/security|secops|appsec|privacy|compliance|^guardian review$/.test(team)) return 'Security Reviewer'
  if (/\bqa\b|tester|testing|test engineer|quality assurance/.test(team)) return 'QA'
  if (/research|explorer|librarian|scientist/.test(team)) return 'Research'
  if (/plan|manag|coordinat|orchestrat|\bceo\b/.test(team)) return 'Management'
  if (/artist|design|illustrat|\bart\b/.test(team)) return 'Art'
  return 'Dev'
}
const displayTools = ['Blender', 'UE5', 'Playwright', 'Browser', 'Terminal', 'VS Code'] as const
export function displayTool(value: unknown) {
  return displayTools.find(tool => tool === value)
}

// Map known tool names to display labels. Never include calls, arguments or paths.
export function software(value: unknown) {
  const name = field(value).toLowerCase().replace(/[-.]/g, '_')
  if (/(^|_)blender(_|$)/.test(name)) return 'Blender'
  if (/(^|_)(ue5|unreal|unrealengine)(_|$)/.test(name)) return 'UE5'
  if (/(^|_)playwright(_|$)/.test(name)) return 'Playwright'
  if (/(^|_)(browser|web_search|websearch|webfetch)(_|$)/.test(name)) return 'Browser'
  if (/(^|_)(exec_command|bash|powershell|shell|shell_command)$/.test(name)) return 'Terminal'
  if (/(^|_)vscode(_|$)/.test(name)) return 'VS Code'
  return undefined
}

export function nativeAgent(s: Session, now: number): Agent {
  // Keep paths, session identifiers and conversation text out of the browser.
  const id = opaqueId(s.harness, s.id)
  const model = publicModel(s.model) || 'Unknown'
  const role = (s.role ?? '').toLowerCase().replace(/[_-]/g, ' ')
  const rank = /^(ceo|orchestrator)$/.test(role)
    ? 'ceo'
    : /\b(lead|manager)\b/.test(role)
      ? 'lead'
      : undefined
  const department = departmentForRole(role)
  const title = rank === 'ceo' ? 'CEO / Orchestrator'
    : rank === 'lead' ? department + ' Lead'
    : role === 'guardian review' ? 'Security reviewer' : artJob(role)
  const parentAgentId = s.parent && s.parent !== s.id ? opaqueId(s.harness, s.parent) : undefined
  return observedAgent({
    id,
    name: nickname(s.nickname) ?? title ?? (s.harness + (parentAgentId ? ' subagent' : ' session')),
    parentAgentId,
    department,
    rank,
    tool: displayTool(s.tool),
    role: title,
    harness: s.harness,
    desktop: s.desktop || undefined,
    model,
    modelType: deployment(model, s.provider || ''),
    skills: [],
    status: displayStatus[s.runtimeStatus],
    runtimeStatus: s.runtimeStatus,
    runtimeTask: taskReference(s.harness, s.taskId),
    updatedAt: s.updatedAt,
  }, now)
}

// Codex can copy another thread's metadata and history into a child rollout.
// Timestamps on copied events can be fresh. Prefer the child's ordinal boundary
// and thread IDs, falling back to the first metadata record in unnamed logs.
function codexSession(s: Session, lines: string[], now: number) {
  const events = lines.map(parse)
  const named = /^[a-f\d-]{36}$/i.test(s.id)
  const own = events.find(e => e.type === 'session_meta' && field(object(e.payload).id) === s.id)
    ?? (!named ? events.find(e => e.type === 'session_meta') : undefined)
  const meta = object(own?.payload)
  const spawn = object(object(object(meta.source).subagent).thread_spawn)
  s.id = field(meta.id) || s.id
  s.parent = field(spawn.parent_thread_id) || field(meta.parent_thread_id) || s.parent
  s.nickname = nickname(spawn.agent_nickname) ?? nickname(meta.agent_nickname)
  const path = spawn.agent_path || meta.agent_path
  const task = typeof path === 'string' ? field(path.slice(path.lastIndexOf('/') + 1)) : ''
  const role = meta.thread_source === 'guardian_review' ? 'guardian review'
    : field(spawn.agent_role) || field(meta.agent_role)
  s.role = artJob(role) || artJob(task) || (role && role !== 'default' ? role : task)
  s.provider = field(meta.model_provider)
  s.desktop = /\bdesktop\b/i.test(field(meta.originator))
  const start = meta.subagent_history_start_ordinal
  let inherited = false
  let terminal = false
  const previousTasks = new Set<string>()
  let last = 0
  const fallback = s.updatedAt
  for (const event of events) {
    const data = object(event.payload)
    if (event.type === 'session_meta') {
      inherited = event !== own && field(data.id) !== s.id
      continue
    }
    const thread = field(data.thread_id)
    if (thread && thread !== s.id) continue
    if (typeof start === 'number' && typeof event.ordinal === 'number') {
      if (event.ordinal < start) continue
      inherited = false
    }
    if (inherited) {
      if (!thread && !(event.type === 'event_msg' && data.type === 'task_started' && start == null)) continue
      inherited = false
    }
    const time = typeof event.timestamp === 'string' ? Date.parse(event.timestamp) : NaN
    if (time > now + 5000 || time < last) continue
    if (event.type === 'turn_context' || event.type === 'token_usage_record')
      s.model = publicModel(data.model) || s.model
    const type = data.type
    if (event.type === 'event_msg') {
      const taskId = field(data.turn_id) || field(data.task_id)
      if (taskId && previousTasks.has(taskId)) continue
      const outcome = codexOutcome(type, data)
      if (type === 'task_started' || type === 'turn_started' || type === 'user_message' ||
          type === 'task_queued' || type === 'task_starting') {
        if (taskId && s.taskId && taskId !== s.taskId) previousTasks.add(s.taskId)
        if (terminal && taskId && taskId === s.taskId) continue
        s.taskId = taskId || (terminal ? undefined : s.taskId)
        terminal = false
        s.tool = undefined
        s.runtimeStatus = type === 'task_queued' ? 'queued' : type === 'task_starting' ? 'starting' : 'running'
      } else if (taskId && s.taskId && taskId !== s.taskId) continue
      else if (outcome) {
        if (terminal && (s.runtimeStatus === 'failed' || s.runtimeStatus === 'cancelled')) continue
        s.runtimeStatus = outcome
        terminal = true
        s.tool = undefined
      } else if (terminal) continue
      else if (type === 'exec_command_begin' || type === 'exec_command_end') {
        s.tool = 'Terminal'
        s.runtimeStatus = 'running'
      } else if (type === 'exec_approval_request' || type === 'request_user_input') s.runtimeStatus = 'waiting'
      else if (type === 'item_completed' || type === 'item_started') {
        const item = object(data.item)
        if (item.type === 'CommandExecution') s.tool = 'Terminal'
        if (s.runtimeStatus === 'waiting' || ['CommandExecution', 'Reasoning', 'McpToolCall'].includes(field(item.type)))
          s.runtimeStatus = 'running'
        else continue
      } else continue
      if (taskId) s.taskId = taskId
    } else if (event.type === 'response_item' && !terminal) {
      if (type === 'function_call' || type === 'custom_tool_call') {
        s.tool = software(data.name)
        s.runtimeStatus = /request_user_input/.test(field(data.name)) ? 'waiting' : 'running'
      } else if (type === 'reasoning' || type === 'function_call_output' || type === 'custom_tool_call_output')
        s.runtimeStatus = 'running'
      else continue
    } else continue
    // Never allow a newer file write, inherited event or trailing token report
    // to renew an old active turn. Keep the mtime fallback for undated records.
    if (Number.isFinite(time)) last = time
    s.updatedAt = Number.isFinite(time) ? time : Math.max(last, fallback)
  }
}

// Desktop audit logs use their own timestamp field.
export function claudeTime(entry: RecordData) {
  const value = entry.timestamp ?? entry._audit_timestamp
  return typeof value === 'string' ? Date.parse(value) : typeof value === 'number' ? value : NaN
}

// Only interpret event kinds, model metadata and session relationships.
export function transcript(
  harness: LogHarness,
  lines: string[],
  id: string,
  updatedAt: number,
  now: number,
  parent?: string,
) {
  const s: Session = { harness, id, updatedAt, parent, runtimeStatus: 'unknown' }
  if (harness === 'Codex') {
    codexSession(s, lines, now)
    return nativeAgent(s, now)
  }
  // A Cowork session has its own ID. Its records name the inner CLI session.
  const cowork = harness === 'Claude Desktop'
  if (cowork) s.desktop = true
  let last = 0
  for (const line of lines) {
    const entry = parse(line)
    const msg = object(entry.message)
    const time = claudeTime(entry)
    if (typeof entry.entrypoint === 'string') s.desktop = cowork || entry.entrypoint.startsWith('claude-desktop')
    if (time > now + 5000 || time < last) continue
    const parentId = field(entry.parentAgentId)
    if (cowork) { /* Identified by its folder. */ }
    else if (s.parent || parentId || entry.isSidechain) {
      s.id = field(entry.agentId) || s.id
      s.parent = parentId || s.parent || field(entry.sessionId)
    } else s.id = field(entry.sessionId) || s.id
    s.role = field(entry.agentType) || field(entry.subagent_type) || s.role
    if (entry.type === 'user') {
      if (!Array.isArray(msg.content) || !msg.content.some((c) => object(c).type === 'tool_result')) {
        s.tool = undefined
        s.taskId = field(entry.turnId) || field(entry.uuid)
      }
      s.runtimeStatus = 'running'
    } else if (entry.type === 'assistant') {
      s.model = publicModel(msg.model) || s.model
      if (Array.isArray(msg.content)) {
        for (const part of msg.content)
          if (object(part).type === 'tool_use') s.tool = software(object(part).name)
      }
      const asks =
        Array.isArray(msg.content) && msg.content.some((c) => object(c).name === 'AskUserQuestion')
      if (entry.isApiErrorMessage) s.runtimeStatus = 'failed'
      else if (asks) s.runtimeStatus = 'waiting'
      else if (msg.stop_reason === 'end_turn' || msg.stop_reason === 'stop_sequence') s.runtimeStatus = 'completed'
      else s.runtimeStatus = 'running'
    } else if (cowork && entry.type === 'result') {
      s.runtimeStatus = entry.is_error || /^error/.test(field(entry.subtype)) ? 'failed' : 'completed'
      s.tool = undefined
    } else if (entry.type === 'system' && entry.subtype === 'turn_duration' && s.runtimeStatus === 'running')
      s.runtimeStatus = 'unknown'
    else continue
    if (Number.isFinite(time)) last = time
    s.updatedAt = Number.isFinite(time) ? time : Math.max(last, updatedAt)
  }
  return nativeAgent(s, now)
}
