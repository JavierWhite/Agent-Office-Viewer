import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

export interface DesktopSession {
  id: string
  transcripts: string[]
  subagents: string[]
  /** Simplified copy of the session. The only host copy when Cowork kept its transcript inside the VM. */
  audits: string[]
}

async function entries(dir: string) {
  try { return await readdir(dir, { withFileTypes: true }) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

// Session folders also hold uploads, outputs and project files. Visit only the
// transcript folder and the audit log, never the user's documents.
async function transcripts(dir: string, session: DesktopSession, depth = 9, nested = false) {
  for (const item of await entries(dir)) {
    const path = join(dir, item.name)
    if (item.isDirectory() && depth) await transcripts(path, session, depth - 1, nested || item.name === 'subagents')
    if (item.isFile() && item.name.endsWith('.jsonl')) (nested ? session.subagents : session.transcripts).push(path)
  }
}

export async function desktopSessions(roots: readonly string[]) {
  const sessions = new Map<string, DesktopSession>()
  async function walk(dir: string, depth: number) {
    for (const item of await entries(dir)) {
      if (!item.isDirectory()) continue
      const path = join(dir, item.name)
      if (!item.name.startsWith('local_')) {
        // Accounts, organizations and the dispatch folder contain sessions.
        if (depth && (item.name === 'agent' || /^[a-f\d-]{36}$/i.test(item.name))) await walk(path, depth - 1)
        continue
      }
      const session = sessions.get(item.name) ?? { id: item.name, transcripts: [], subagents: [], audits: [] }
      sessions.set(item.name, session)
      await transcripts(join(path, '.claude', 'projects'), session)
      if ((await entries(path)).some(file => file.isFile() && file.name === 'audit.jsonl'))
        session.audits.push(join(path, 'audit.jsonl'))
    }
  }
  for (const root of roots) await walk(join(root, 'local-agent-mode-sessions'), 3)
  return [...sessions.values()]
}
