import type { Agent } from './agent.ts'

export const sourceNames = ['Codex', 'Claude Code', 'Claude Desktop', 'OpenCode', 'Custom JSON'] as const
export type FeedSource = (typeof sourceNames)[number]
// Interactive snapshots only. Polls and the background monitor retain their smaller samples.
export const snapshotLimits = { Codex: 384, 'Claude Code': 96, 'Claude Desktop': 96, OpenCode: 96 } as const
export type NativeSource = keyof typeof snapshotLimits
export function nativeSource(source: FeedSource): source is NativeSource {
  return Object.hasOwn(snapshotLimits, source)
}
export const ranges = { realtime: 'Real-time', hour: 'Last hour', day: 'Last 24 hours', week: 'Last 7 days', month: 'Last 30 days' }
export type Range = keyof typeof ranges
export interface Source {
  name: string
  count: number
  /** Scope of a partial sample. Unlike diagnostic notes, this does not warrant an inbox alert. */
  coverage?: string
  note?: string
}
export interface Feed {
  agents: Agent[]
  /** Recent observations including terminal events, available in real-time mode. */
  runtime?: Agent[]
  sources: Source[]
}

export interface SessionHistory {
  capturedAt: number
  range: Range
  sources: Source[]
  agents: Agent[]
}
