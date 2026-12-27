import type { Update } from '../types/atlas.ts'

// Uniform time intervals, including quiet periods. Preserve simultaneous
// reports from parallel teammates and place the final event in the last bin.
export function timeline(events: Update[], started: number, ended?: number) {
  const end = events.reduce((last, e) => Math.max(last, e.at), ended ?? started)
  const duration = Math.max(0, end - started)
  const count = Math.min(40, Math.max(1, Math.ceil(duration / 1000)))
  const bins = Array.from({ length: count }, () => ({ total: 0, issues: 0 }))
  for (const e of events) {
    const index = Math.floor((e.at - started) * count / Math.max(1, duration))
    const bin = bins[Math.max(0, Math.min(index, count - 1))]
    bin.total++
    if (e.kind === 'issue') bin.issues++
  }
  return { bins, duration, peak: Math.max(1, ...bins.map(bin => bin.total)) }
}

export function elapsed(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  if (seconds < 60) return seconds + 's'
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? minutes + 'm ' + seconds % 60 + 's' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
}
