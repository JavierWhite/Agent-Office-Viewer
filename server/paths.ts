import { homedir } from 'node:os'
import { join } from 'node:path'

export function sourcePaths(env = process.env, home = homedir()) {
  return {
    codex: join(env.CODEX_HOME || join(home, '.codex'), 'sessions'),
    claude: join(env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'projects'),
    opencode:
      env.OPENCODE_DB || join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'opencode', 'opencode.db'),
    custom: env.AGENT_OFFICE_DIR || join(process.cwd(), '.agent-office'),
  }
}
