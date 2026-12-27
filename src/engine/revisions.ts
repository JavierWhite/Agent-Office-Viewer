import type { Revision } from '../types/review.ts'

export function displayPath(root: string, file = '', absolute = false) {
  if (!absolute) return file || '.'
  if (!file || file === '.') return root
  const separator = root.includes('\\') ? '\\' : '/'
  return root.replace(/[\\/]$/, '') + separator + file.replaceAll('/', separator)
}

// Git returns children before parents. Reserve a lane for each pending parent
// and reuse empty lanes without making unrelated lines jump sideways.
export function revisionLanes(commits: Revision[], tip = '') {
  const lanes: string[] = []
  const included = new Set([tip])
  const rows = []
  function reserve(id: string, preferred?: number) {
    const same = lanes.indexOf(id)
    if (same !== -1) return same
    const free = lanes.indexOf('')
    const lane = preferred ?? (free === -1 ? lanes.length : free)
    lanes[lane] = id
    return lane
  }
  for (const commit of commits) {
    if (tip && !included.has(commit.hash)) continue
    const prior = lanes.indexOf(commit.hash)
    const lane = reserve(commit.hash)
    const through = lanes.flatMap((id, i) => id && i !== lane ? [i] : [])
    lanes[lane] = ''
    const edges = commit.parents.map((id, i) => {
      included.add(id)
      return reserve(id, i === 0 ? lane : undefined)
    })
    rows.push({ commit, lane, through, edges, incoming: prior !== -1 })
  }
  return { rows, width: 12 + lanes.length * 18 }
}
