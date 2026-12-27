import { appendFileSync, mkdirSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Tokens, UsageEvent } from '../src/types/usage.ts'
import { field, object, parse } from './session.ts'

export function amount(n: unknown) {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1e12 ? n : undefined
}
function count(n: unknown) {
  return Number.isSafeInteger(n) ? amount(n) ?? 0 : 0
}
export function safeModel(value: unknown) {
  const name = field(value)
  return /^[\w][\w.:+-]*(?:\/[\w.:+-]+)?$/.test(name) &&
    !/(?:^|\/)(?:sk-|gh[pousr]_|github_pat_|AKIA|eyJ)|token|secret|password/i.test(name) ? name : 'Unknown'
}
export function tokenFields(kind: 'codex' | 'claude' | 'open' | 'ollama', raw: unknown): Tokens {
  const t = object(raw), cache = object(t.cache)
  const read = count(kind === 'claude' ? t.cache_read_input_tokens : kind === 'open' ? cache.read : t.cached_input_tokens)
  const write = count(kind === 'claude' ? t.cache_creation_input_tokens : kind === 'open' ? cache.write : t.cache_write_input_tokens)
  const base = count(kind === 'open' ? t.input : kind === 'ollama' ? t.prompt_eval_count : t.input_tokens)
  const input = kind === 'claude' || kind === 'open' ? base + read + write : base
  const cached = Math.min(read, input), written = Math.min(write, input - cached)
  const reasoning = count(kind === 'open' ? t.reasoning : t.reasoning_output_tokens)
  const output = kind === 'open' ? count(t.output) + reasoning : count(kind === 'ollama' ? t.eval_count : t.output_tokens)
  return { input, output, cached, written, reasoning: Math.min(output, reasoning) }
}

export const usageDirectory = () => join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'AgentOffice', 'usage')

// Keep the caller's retention choice across asynchronous harness callbacks.
// Multiple offices in the same process must not share counters.
export interface UsageScope {
  persist: boolean
  started: number
  events: UsageEvent[]
}
export const usageScope = new AsyncLocalStorage<UsageScope>()

// The office's isolated CLIs discard their sessions. Keep only numeric counters and
// the allocation label. Local inference has no metered API charge.
export function harnessTokens(harness: string, output: string): Tokens[] {
  if (harness === 'Claude Code') return [tokenFields('claude', parse(output).usage)]
  const values: Tokens[] = []
  for (const line of output.split('\n')) {
    const event = parse(line)
    if (harness === 'Codex' && event.type === 'turn.completed') values.push(tokenFields('codex', event.usage))
    if (harness === 'OpenCode' && event.type === 'step_finish') values.push(tokenFields('open', object(event.part).tokens))
  }
  return values
}

export function logUsage(harness: string, model: string, local: boolean, tokens: Tokens) {
  if (!tokens.input && !tokens.output) return
  const at = Date.now()
  const data: UsageEvent = { at, harness, model: safeModel(model), local,
    input: count(tokens.input), cached: count(tokens.cached), written: count(tokens.written),
    output: count(tokens.output), reasoning: count(tokens.reasoning), cost: local ? 0 : undefined }
  const scope = usageScope.getStore()
  if (scope && !scope.persist) {
    scope.events.push(data)
    if (scope.events.length > 50_000) scope.events.splice(0, 1000)
    return
  }
  try {
    const dir = usageDirectory()
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, new Date(at).toISOString().slice(0, 10) + '.jsonl'), JSON.stringify(data) + '\n', { mode: 0o600 })
  } catch {
    // Metering must never retry a chargeable model call.
    console.warn('Unable to save local usage counters.')
  }
}
