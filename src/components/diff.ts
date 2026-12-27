import type { Change } from '../types/atlas'

type Line = { mark: '+' | '-' | ' '; old?: number; next?: number; text: string }

export function diff(file: Change) {
  // Keep line endings in the comparison so a missing final newline is visible.
  const lines = (value: string) => value.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const old = lines(file.before ?? '')
  const next = lines(file.after)
  const rows: Line[] = []
  let i = 0,
    j = 0,
    endOld = old.length,
    endNew = next.length
  function same() {
    rows.push({ mark: ' ', old: i + 1, next: ++j, text: old[i++] })
  }
  while (i < endOld && old[i] === next[j]) same()
  while (endOld > i && endNew > j && old[endOld - 1] === next[endNew - 1]) {
    endOld--
    endNew--
  }
  // Align changed lines by their longest common subsequence. Large replacements
  // fall back to a complete removal/addition to limit memory usage.
  const start = i
  const width = endNew - start + 1
  const size = (endOld - start + 1) * width
  const lengths = size <= 1_000_000 ? new Uint32Array(size) : null
  const index = (a: number, b: number) => (a - start) * width + b - start
  if (lengths) {
    for (let a = endOld - 1; a >= start; a--) {
      for (let b = endNew - 1; b >= start; b--) {
        const k = index(a, b)
        lengths[k] =
          old[a] === next[b] ? lengths[k + width + 1] + 1 : Math.max(lengths[k + width], lengths[k + 1])
      }
    }
  }
  while (i < endOld || j < endNew) {
    const k = index(i, j)
    if (i < endOld && j < endNew && old[i] === next[j]) same()
    else if (j === endNew || (i < endOld && (!lengths || lengths[k + width] >= lengths[k + 1])))
      rows.push({ mark: '-', old: i + 1, text: old[i++] })
    else rows.push({ mark: '+', next: j + 1, text: next[j++] })
  }
  while (i < old.length) same()
  return rows
}

export function context(rows: Line[]) {
  const shown: (Line | number)[] = []
  for (let i = 0; i < rows.length; ) {
    const start = i
    while (i < rows.length && rows[i].mark === ' ') i++
    if (i - start > 8) {
      const left = start === 0 ? 0 : 3
      const right = i === rows.length ? 0 : 3
      shown.push(...rows.slice(start, start + left), i - start - left - right, ...rows.slice(i - right, i))
    } else shown.push(...rows.slice(start, i))
    if (i < rows.length) shown.push(rows[i++])
  }
  return shown
}
