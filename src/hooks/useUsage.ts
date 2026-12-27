import { useEffect, useState } from 'react'
import type { UsageReport } from '../types/usage'

export function useUsage(live: boolean) {
  const [report, setReport] = useState<UsageReport>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!live) return
    const stop = new AbortController()
    let timer = 0
    async function update() {
      try {
        const res = await fetch('/api/usage', {
          headers: { 'X-Agent-Office': '1' },
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(20000)]),
        })
        if (!res.ok) throw new Error()
        const next: UsageReport = await res.json()
        if (!next.periods || !Array.isArray(next.allowances)) throw new Error()
        if (stop.signal.aborted) return
        setReport(next)
        setFailed(false)
      } catch {
        if (!stop.signal.aborted) setFailed(true)
      } finally {
        if (!stop.signal.aborted) timer = window.setTimeout(update, 10000)
      }
    }
    void update()
    return () => {
      stop.abort()
      window.clearTimeout(timer)
    }
  }, [live, attempt])
  return { report, failed, refresh: () => retry(n => n + 1) }
}
