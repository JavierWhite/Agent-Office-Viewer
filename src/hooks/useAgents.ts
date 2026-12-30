import { nativeFreshMs, runtimeSnapshot, type RuntimeView } from '../engine/workflow'
import { useCharacters } from './useCharacters'
import { useEffect, useMemo, useState } from 'react'
import { useAtlas } from './useAtlas'
import { disconnectedRuntime, liveRoster, visibleVisitors } from './liveRoster'
import { distinctVisitors } from '../engine/characters'
import { genderKey, wardrobeKey, withGender, withWardrobe } from '../engine/identity'
import { clearSessions, isCleared, type Cleared } from '../engine/tidy'
import type { Wardrobe } from '../types/agent'
import { sampleAgents } from '../data/agents.ts'
import { filterAgents, initialFilters, type Agent, type AgentGender, type Filters } from '../types/agent.ts'
import { ranges, sourceNames, type Feed, type Range, type FeedSource } from '../types/feed.ts'

export type Label = Pick<Agent, 'name' | 'department' | 'role' | 'rank' | 'tool' | 'parentAgentId'>
const empty: Feed = { agents: [], sources: [] }
const labelKey = 'office.labels'
const gendersKey = 'office.genders'
const clothesKey = 'office.wardrobe'
const clearedKey = 'office.clearedSessions'
const sourcesKey = 'office.feedSources'
function savedSources(): FeedSource[] {
  try {
    const saved = JSON.parse(localStorage.getItem(sourcesKey) ?? 'null')
    if (Array.isArray(saved)) return sourceNames.filter(s => saved.includes(s))
  } catch { /* Use standard adapters when saved preferences are unreadable. */ }
  return [...sourceNames]
}
function savedPreferences<T>(key: string): Record<string, T> {
  try {
    const data = JSON.parse(localStorage.getItem(key) || '{}')
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch {
    return {}
  }
}
function savedRange(): Range {
  const saved = localStorage.getItem('office.range')
  return saved && Object.hasOwn(ranges, saved) ? (saved as Range) : 'day'
}

// Keep seats stable between polls, even as sessions change recency.
function merge(previous: Agent[], incoming: Agent[]) {
  const latest = new Map(incoming.map((agent) => [agent.id, agent]))
  const next: Agent[] = []
  for (const old of previous) {
    const updated = latest.get(old.id)
    if (!updated) continue
    next.push(JSON.stringify(old) === JSON.stringify(updated) ? old : updated)
    latest.delete(old.id)
  }
  next.push(...latest.values())
  return previous.length === next.length && previous.every((a, i) => a === next[i]) ? previous : next
}
export function useAgents(offline = false) {
  const [filters, setFilters] = useState(initialFilters)
  const [live, setLive] = useState(!offline)
  const office = useAtlas(live)
  const [range, setRange] = useState<Range>(savedRange)
  const registry = useCharacters(live)
  const [runtime,setRuntime] = useState<RuntimeView>()
  const [feed, setFeed] = useState<Feed>(empty)
  const [loading, setLoading] = useState(live)
  const [error, setError] = useState('')
  const [retry, refresh] = useState(0)
  const [enabled, enable] = useState(savedSources)
  function selectSources(selected: FeedSource[]) {
    const next = sourceNames.filter(s => selected.includes(s))
    localStorage.setItem(sourcesKey, JSON.stringify(next))
    setRuntime(undefined)
    setFeed(empty)
    setLoading(live)
    setError('')
    setFilters(initialFilters)
    enable(next)
  }
  function connect(next: boolean, nextRange: Range) {
    if (offline) return
    localStorage.setItem('office.range', nextRange)
    if (live !== next || range !== nextRange) {
      setFeed(empty)
      setRuntime(undefined)
      setFilters(initialFilters)
      setLoading(next)
      setError('')
      setLive(next)
      setRange(nextRange)
    } else if (next) refresh((n) => n + 1)
  }
  useEffect(() => {
    if (!live) return
    const controller = new AbortController()
    let timer = 0
    async function poll() {
      try {
        const started = Date.now()
        const query = new URLSearchParams({ range, sources: enabled.join(',') })
        const res = await fetch('/api/office?' + query, {
          headers: { 'X-Agent-Office': '1' },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(nativeFreshMs)]),
        })
        if (!res.ok) throw new Error()
        const next: Feed = await res.json()
        if (controller.signal.aborted) return
        if (Date.now() - started >= nativeFreshMs || !Array.isArray(next.agents) || !Array.isArray(next.sources)) throw new Error()
        const at = Date.now()
        setRuntime(prev=>runtimeSnapshot(prev,(next.runtime ?? next.agents).filter(a=>!a.id.startsWith('office:')),at,true))
        setFeed((prev) => {
          const agents = merge(prev.agents, next.agents)
          return prev.agents === agents && JSON.stringify(prev.sources) === JSON.stringify(next.sources)
            ? prev
            : { agents, sources: next.sources }
        })
        setError('')
      } catch {
        if (!controller.signal.aborted) {
          const at = Date.now()
          setRuntime(prev => disconnectedRuntime(prev, at))
          setError('Live updates unavailable. Run the local dev or preview server.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
          timer = window.setTimeout(poll, range === 'realtime' ? 1000 : 2000)
        }
      }
    }
    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [live, range, retry, enabled])
  useEffect(() => {
    if (!live || !runtime?.connected) return
    const last = runtime.at
    const expiry = window.setTimeout(() => {
      const now = Date.now()
      setRuntime(previous => previous?.connected && previous.at === last
        ? disconnectedRuntime(previous, now) : previous)
    }, Math.max(0, last + nativeFreshMs + 1 - Date.now()))
    return () => window.clearTimeout(expiry)
  }, [live, runtime?.connected, runtime?.at])
  const [labels, setLabels] = useState(() => savedPreferences<Label>(labelKey))
  const [genders, setGenders] = useState(() => savedPreferences<AgentGender>(gendersKey))
  const [clothes, setClothes] = useState(() => savedPreferences<Wardrobe>(clothesKey))
  function dress(agent: Agent, patch: Wardrobe) {
    const key = wardrobeKey(agent, live)
    const next = { ...clothes, [key]: { ...clothes[key], ...patch } }
    localStorage.setItem(clothesKey, JSON.stringify(next))
    setClothes(next)
  }
  function setGender(agent: Agent, gender: AgentGender | undefined) {
    const key = genderKey(agent, live)
    const next = { ...genders }
    if (gender) next[key] = gender
    else delete next[key]
    localStorage.setItem(gendersKey, JSON.stringify(next))
    setGenders(next)
  }
  const [cleared, setCleared] = useState(() => savedPreferences<number>(clearedKey))
  function saveCleared(next: Cleared) {
    localStorage.setItem(clearedKey, JSON.stringify(next))
    setCleared(next)
  }
  // Return the earlier state so the caller can offer to undo.
  function clear(sessions: Agent[]) {
    saveCleared(clearSessions(cleared, sessions, Date.now()))
    return cleared
  }
  function rename(id: string, label?: Label) {
    const next = { ...labels }
    if (label) next[id] = label
    else delete next[id]
    localStorage.setItem(labelKey, JSON.stringify(next))
    setLabels(next)
  }
  const visitors = useMemo(
    () =>
      live
        ? distinctVisitors(feed.agents.filter((a) => !a.id.startsWith('office:') && !isCleared(a, cleared))).map((agent) => {
            const label = Object.hasOwn(labels, agent.id) ? labels[agent.id] : undefined
            if (!label) return agent
            return {
              ...agent,
              name: label.name,
              department: label.department,
              role: label.role || agent.role,
              rank: label.rank || agent.rank,
              parentAgentId:
                label.parentAgentId === undefined ? agent.parentAgentId : label.parentAgentId || undefined,
              tool: label.tool || agent.tool,
            }
          })
        : [],
    [live, feed.agents, labels, cleared],
  )
  const agents = useMemo(() => {
    const roster = live
      ? [...liveRoster(office.agents, office.connected), ...visibleVisitors(visitors, !!runtime?.connected)]
      : sampleAgents
    return roster.map((agent) => {
      const person = withGender(agent, live, genders)
      return withWardrobe(person, clothes[wardrobeKey(person, live)])
    })
  }, [live, office.agents, office.connected, runtime?.connected, visitors, genders, clothes])
  function changeFilters(patch: Partial<Filters>) {
    const next = { ...filters, ...patch }
    setFilters(next)
  }
  const visible = useMemo(() => filterAgents(agents, filters), [agents, filters])
  return {
    agents,
    filters,
    changeFilters,
    visible,
    labels,
    setGender,
    dress,
    office,
    sessions: visitors.length,
    workflow: {registry,runtime,atlas:office.runtime,range,sources:feed.sources,enabled},
    rename,
    clear,
    restoreCleared: saveCleared,
    connection: { live, range, sources: feed.sources, enabled, selectSources, loading, error, connect },
  }
}
