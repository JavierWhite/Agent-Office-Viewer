import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { checks, type Check, type ProductionStatus } from '../src/types/production.ts'

// No client-chosen paths, process discovery, remote URLs or job output.
export async function productionStatus(directory = '.tmp/production', now = Date.now()): Promise<ProductionStatus> {
  const result: ProductionStatus = { source: 'local', run: null, pr: null }
  const validTime = (t: number) => Number.isSafeInteger(t) && t > 0 && t <= now + 5000
  try {
    const path = join(directory, 'run.json')
    const info = await lstat(path)
    if (!info.isFile() || info.size > 16384) return result
    const { id, revision, state, updatedAt, steps } = JSON.parse(await readFile(path, 'utf8'))
    if (typeof id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
        typeof revision !== 'string' || !/^[a-f0-9]{40}$/.test(revision) || !validTime(updatedAt) ||
        !['running','passed','failed','cancelled'].includes(state) ||
        !Array.isArray(steps) || steps.length !== checks.length) return result
    const safe: Check[] = []
    for (const name of checks) {
      const step = steps.find(s => s.name === name)
      if (!step || !validTime(step.updatedAt) || step.updatedAt > updatedAt ||
          !['queued','running','passed','failed','cancelled'].includes(step.state)) return result
      safe.push({ name, state: step.state, updatedAt: step.updatedAt })
    }
    const firstOpen = safe.findIndex(step => step.state !== 'passed')
    if (firstOpen < 0 ? state !== 'passed' :
      (state === 'passed' || safe[firstOpen].state !== state || safe.slice(firstOpen+1).some(s => s.state !== 'queued')))
      return result
    result.run = { id, revision, state: state === 'running' && now - updatedAt > 90_000 ? 'stale' : state,
      updatedAt, steps: safe }
  } catch {
    // Missing, interrupted and malformed records have no trustworthy state.
  }
  return result
}
