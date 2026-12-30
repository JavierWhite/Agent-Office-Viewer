import { runtimeSnapshot, atlasAgents, type RuntimeView } from '../engine/workflow'
import { useEffect, useRef, useState } from 'react'
import type { OfficeState, ProjectSpec, RosterChange, VoteAction } from '../types/atlas'
import { configureCrew } from '../data/crew'
import { disconnectedRuntime } from './liveRoster'

const headers = { 'X-Agent-Office': '1' }
export type ChatTarget = { agent?: string; staffing: boolean }
export const chatEvent = 'office:chat'

export function openAgentChat(agent?: string, staffing = false) {
  window.dispatchEvent(new CustomEvent<ChatTarget>(chatEvent, { detail: { agent, staffing } }))
}

// Keep private replies on the initiating request, outside the shared office stream.
export async function requestChat(agent: string, content: { message: string } | { clear: true }, signal: AbortSignal) {
  const res = await fetch('/api/atlas', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat: { agent, ...content } }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data?.error || 'Chat request failed.')
  if ('clear' in content) return ''
  if (typeof data?.reply !== 'string' || !data.reply.trim()) throw new Error('No reply received. Try again.')
  return data.reply as string
}

export function projectRequest<T = void>(params: Record<string, string | boolean>): Promise<T> {
  return localRequest('/api/project', params)
}
export async function localRequest<T = void>(route: string, params: Record<string, unknown>): Promise<T> {
  const res = await fetch(route, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(params.action === 'pick' ? 185000 : 30000),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data?.error || 'Project request failed.')
  return data as T
}

export function useAtlas(live: boolean) {
  const lastSession = useRef<string>('')
  const [runtime, setRuntime] = useState<RuntimeView>()
  const [state, setState] = useState<OfficeState>({ missions: [], ready: false })
  const [connected, connect] = useState(false)
  const [failures, failed] = useState(0)
  const [attempt, retry] = useState(0)
  const [sending, send] = useState(false)
  useEffect(() => {
    if (!live) {
      connect(false)
      setRuntime(undefined)
      return
    }
    const controller = new AbortController()
    let timer = 0
    async function stream() {
      const connection = new AbortController()
      // The server writes a heartbeat every 15 seconds, including while idle.
      let heartbeat = window.setTimeout(() => connection.abort(), 38000)
      let previous: OfficeState['services']
      try {
        const res = await fetch('/api/atlas', {
          headers: { ...headers, Accept: 'application/x-ndjson' },
          signal: AbortSignal.any([controller.signal, connection.signal]),
        })
        if (!res.ok || !res.body) throw new Error()
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
        let pending = ''
        while (!controller.signal.aborted) {
          const { done, value } = await reader.read()
          if (done || controller.signal.aborted || connection.signal.aborted) break
          window.clearTimeout(heartbeat)
          heartbeat = window.setTimeout(() => connection.abort(), 38000)
          const lines = (pending + value).split('\n')
          pending = lines.pop() ?? ''
          for (const line of lines)
            if (line) {
              const snapshot: OfficeState = JSON.parse(line)
              // A new connection starts with a full snapshot, even after a server restart.
              if (previous && snapshot.services && previous.revision >= snapshot.services.revision)
                snapshot.services = previous
              previous = snapshot.services
              configureCrew(snapshot.roster ?? { additions: [], removed: [] })
              const at = Date.now()
              const session = snapshot.session?.started + '-' + snapshot.session?.history
              const reset = lastSession.current !== session
              lastSession.current = session
              setRuntime(prev => runtimeSnapshot(reset ? undefined : prev, atlasAgents(snapshot, at), at, true))
              setState(snapshot)
              failed(0)
              connect(true)
            }
        }
      } catch {
        // A restarted local service resumes with a complete snapshot.
      } finally {
        window.clearTimeout(heartbeat)
        if (!controller.signal.aborted) {
          const at = Date.now()
          setRuntime(prev => disconnectedRuntime(prev, at))
          failed(n => n + 1)
          connect(false)
          timer = window.setTimeout(stream, 2500)
        }
      }
    }
    void stream()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [live, attempt])

  async function submit(
    data:
      | {
          task: string
          leads: string[]
          full: boolean
          project?: ProjectSpec
          swarm?: boolean
          gptAtlas?: boolean
          efficientLeads?: boolean
          workflow?: import('../types/projectWorkflow').WorkflowApproval
          rounds?: boolean
        }
      | { cancel: string }
      | { retryLocal: string }
      | { roster: RosterChange | import('../types/atlas').TeamTidy }
      | { toolAccess: import('../types/agentTools').ToolAction }
      | { idleCleanup: import('../types/idleCleanup').IdlePolicy }
      | { history: { action: 'clear' | 'restore'; ids: string[] } }
      | { vote: VoteAction }
      | { swarmTask: string },
  ) {
    send(true)
    try {
      const res = await fetch('/api/atlas', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(10000),
      })
      const result = await res.json()
      if (!res.ok) return String(result.error || 'Request failed.')
    } catch {
      return 'Atlas is offline. Check the local server.'
    } finally {
      send(false)
    }
  }
  return { ...state, runtime, connected, submit, sending, failures, reconnect: () => retry(n => n + 1) }
}
export type AtlasController = ReturnType<typeof useAtlas>
