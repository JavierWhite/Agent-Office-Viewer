import { useEffect, useState } from 'react'
import type { OfficeState } from '../types/atlas'
import type { Source } from '../types/feed'
import { member } from '../data/crew'

const storageKey = 'office.dismissed'
function saved(): string[] {
  try {
    const ids = JSON.parse(localStorage.getItem(storageKey) || '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string').slice(-200) : []
  } catch {
    return []
  }
}

export function useInbox(office: OfficeState, sources: Source[]) {
  const persist = office.session?.history === true
  const [stored, setStored] = useState(saved)
  const [temporary, setTemporary] = useState<{ started?: number; ids: string[] }>({ ids: [] })
  const dismissed = persist ? stored : temporary.started === office.session?.started ? temporary.ids : []
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === storageKey) setStored(saved())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const completed = office.missions.filter((m) => m.status !== 'review' && m.status !== 'running')
  const notices = completed.map((m) => ({
    id: m.id, label: m.title, kind: m.status as string, at: m.events.at(-1)?.at ?? m.started,
  }))
  const vote = office.vote
  if (vote && vote.status !== 'running') {
    const name = member(vote.nominee)?.name
    notices.push({
      id: 'staffing-' + vote.id + '-' + vote.status,
      label: 'Staffing vote' + (name ? ' · ' + name : ''),
      kind: vote.status === 'pending' ? 'Awaiting your decision in Agent chat' : vote.status,
      at: vote.started,
    })
  }
  const sourceWarnings = sources.filter((s) => s.note && s.note !== 'Not found').map((s) => ({
    id: 'source-' + s.name, label: 'Check ' + s.name + ' in Live mode', kind: 'source', at: 0,
  }))
  const entries = [...sourceWarnings, ...notices.sort((a, b) => b.at - a.at)]
  function mark(ids: string[], clear: boolean) {
    const next = clear
      ? Array.from(new Set([...dismissed, ...ids])).slice(-200)
      : dismissed.filter((id) => !ids.includes(id))
    if (persist) {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setStored(next)
    } else setTemporary({ started: office.session?.started, ids: next })
  }
  return {
    completed, mark,
    visible: entries.filter((entry) => !dismissed.includes(entry.id)),
    cleared: entries.filter((entry) => dismissed.includes(entry.id)),
  }
}
export type Inbox = ReturnType<typeof useInbox>
