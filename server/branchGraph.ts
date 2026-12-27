import { opendir } from 'node:fs/promises'
import { join } from 'node:path'
import type { BranchGraph } from '../src/types/review.ts'
import { label, metadata, regular } from './reviewFiles.ts'

type Git = (args: string[]) => Promise<{ text: string; truncated: boolean }>
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const cap = 64
const windowSize = 100

// Only resolved object IDs go to the sandboxed Git process. Never pass a
// project-supplied name, reflog expression, pathspec or git config to it.
async function readRefs(dir: string) {
  const refs = new Map<string, string>()
  let limited = false, visits = 0
  function add(ref: string, hash: string) {
    if (!/^refs\/(?:heads|remotes)\/[^\\\s]+$/u.test(ref) || ref.endsWith('/HEAD')) return
    if (!label(ref, 250) || ref.length > 250 || !oid.test(hash)) {
      limited = true
      return
    }
    if (refs.size < cap || refs.has(ref)) refs.set(ref, hash)
    else limited = true
  }
  async function read(folder: string, depth: number) {
    if (depth > 12 || visits >= 256) { limited = true; return }
    if (!await regular(dir, folder, true)) return
    for await (const item of await opendir(join(dir, folder))) {
      if (++visits > 256) { limited = true; break }
      const path = folder + '/' + item.name
      if (item.isDirectory()) await read(path, depth + 1)
      else if (item.isFile()) add(path, (await metadata(dir, path, 128)).trim())
    }
  }
  // Loose refs take precedence over stale packed entries.
  await read('refs/heads', 0)
  await read('refs/remotes', 0)
  const data = await metadata(dir, 'packed-refs', 2 * 1024 * 1024)
  if (!data && await regular(dir, 'packed-refs')) limited = true
  for (const line of data.split(/\r?\n/)) {
    const [hash, ref] = line.split(' ')
    if (ref && !refs.has(ref)) add(ref, hash)
  }
  return {
    refs: Array.from(refs, ([ref, hash]) => ({
      name: ref.replace(/^refs\/(?:heads|remotes)\//, ''), hash, remote: ref.startsWith('refs/remotes/'),
    })),
    limited,
  }
}

// Commit objects have no rebase flag. Only completed local HEAD operations
// count. Discard messages, branch payloads, identities and unfinished sessions.
export function rebaseEvents(data: string) {
  const result: BranchGraph['rebases'] = []
  let start: { from: string; onto: string } | undefined
  for (const line of data.split(/\r?\n/)) {
    const tab = line.indexOf('\t')
    if (tab < 0) continue
    const op = line.slice(tab + 1).match(/^rebase(?: -i)? \((start|finish|abort)\):/)
    if (!op) continue
    const [from, to] = line.split(' ', 2)
    const time = line.slice(0, tab).match(/ (\d{1,11}) [+-]\d{4}$/)
    if (!time || !oid.test(from) || !oid.test(to)) continue
    if (op[1] === 'start') start = { from, onto: to }
    else {
      if (op[1] === 'finish') result.push({ ...start, to, at: Number(time[1]) * 1000 })
      start = undefined
    }
  }
  return result.slice(-20).reverse()
}

export async function branchGraph(dir: string, head: string, git: Git): Promise<BranchGraph> {
  const [{ refs, limited }, log] = await Promise.all([
    readRefs(dir), metadata(dir, 'logs/HEAD', 2 * 1024 * 1024),
  ])
  const graph: BranchGraph = {
    refs, head, commits: [], limited, rebases: rebaseEvents(log), reflog: !!log,
  }
  const ids = [...new Set([head, ...refs.map(ref => ref.hash)].filter(id => oid.test(id)))]
  if (!ids.length) return graph
  const read = (tips: string[]) => git([
    'log', '--topo-order', '--no-decorate', '--no-notes', '--no-show-signature',
    '-n', String(windowSize + 1), '-z', '--format=%H%x1f%P%x1f%ct%x1f%s', ...tips, '--',
  ])
  const output = await read(ids).catch(() => {
    if (!head) throw new Error('No readable tips')
    graph.refs = refs.filter(ref => ref.hash === head)
    graph.limited = true
    return read([head])
  })
  graph.limited ||= output.truncated
  for (const line of output.text.split('\0')) {
    if (!line) continue
    if (graph.commits.length === windowSize) { graph.limited = true; break }
    const [hash, links, seconds, ...message] = line.split('\x1f')
    const parents = links ? links.split(' ') : []
    if (!oid.test(hash) || !parents.every(id => oid.test(id)) || !/^\d{1,11}$/.test(seconds)) continue
    const subject = label(message.join('\x1f'), 160) || 'Private commit'
    graph.commits.push({ hash, parents, at: Number(seconds) * 1000, subject })
  }
  return graph
}
