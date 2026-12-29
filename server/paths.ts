import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Claude Desktop keeps Cowork and local chat sessions in its own data folder.
// Its Code tab writes to the Claude Code projects folder instead.
function claudeDesktopRoots(env: NodeJS.ProcessEnv, home: string, platform: NodeJS.Platform) {
  if (env.CLAUDE_DESKTOP_DIR) return [env.CLAUDE_DESKTOP_DIR]
  const names = ['Claude', 'Claude-3p']
  if (platform === 'darwin') return names.map(name => join(home, 'Library', 'Application Support', name))
  if (platform !== 'win32') return names.map(name => join(env.XDG_CONFIG_HOME || join(home, '.config'), name))
  const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
  const roaming = env.APPDATA || join(home, 'AppData', 'Roaming')
  const roots = [join(roaming, 'Claude'), join(local, 'Claude-3p')]
  try {
    // The packaged Windows app has its AppData writes redirected here.
    for (const name of readdirSync(join(local, 'Packages'))) if (/^Claude_/i.test(name))
      roots.push(join(local, 'Packages', name, 'LocalCache', 'Roaming', 'Claude'),
        join(local, 'Packages', name, 'LocalCache', 'Local', 'Claude-3p'))
  } catch { /* No packaged apps for this account. */ }
  return roots
}

export function sourcePaths(env = process.env, home = homedir(), platform = process.platform) {
  const codex = env.CODEX_HOME || join(home, '.codex')
  return {
    codex: join(codex, 'sessions'),
    // Archiving a thread in the Codex app moves its log here.
    codexArchive: join(codex, 'archived_sessions'),
    claude: join(env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'projects'),
    claudeDesktop: claudeDesktopRoots(env, home, platform),
    opencode:
      env.OPENCODE_DB || join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'opencode', 'opencode.db'),
    custom: env.AGENT_OFFICE_DIR || join(process.cwd(), '.agent-office'),
  }
}
