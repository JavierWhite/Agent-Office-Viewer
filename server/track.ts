import { spawn } from 'node:child_process'
import { randomUUID, createHash } from 'node:crypto'
import { mkdirSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { AgentStatus } from '../src/types/agent.ts'
import { snapshot } from './snapshots.ts'

// Run from any working directory. Relative command arguments stay relative to the caller.
const root = process.env.AGENT_OFFICE_DIR || join(import.meta.dirname, '..', '.agent-office')
const args = process.argv.slice(2)
const boundary = args.indexOf('--')
const [command, ...commandArgs] = boundary === -1 ? [] : args.slice(boundary + 1)
const { values } = parseArgs({
  args: boundary === -1 ? args : args.slice(0, boundary),
  options: {
    id: { type: 'string' },
    harness: { type: 'string' },
    name: { type: 'string' },
    department: { type: 'string' },
    status: { type: 'string' },
    parentAgentId: { type: 'string' },
    model: { type: 'string' },
    modelType: { type: 'string' },
    skills: { type: 'string' },
    rank: { type: 'string' },
    role: { type: 'string' },
    tool: { type: 'string' },
  },
})
if (!values.harness || (!command && (!values.id || !values.status))) {
  console.error(
    'Use --harness NAME [--id ID] -- executable [args] or --harness NAME --id ID --status working|idle|error|waiting',
  )
  process.exit(2)
}
const id = values.id || randomUUID()
const agent = snapshot(
  {
    ...values,
    id,
    name: values.name || values.harness,
    skills: values.skills?.split(','),
    status: command ? 'working' : values.status,
  },
  Date.now(),
)
mkdirSync(root, { recursive: true })
const file = join(
  root,
  'tracked-' + createHash('sha256').update(agent.id).digest('hex').slice(0, 20) + '.json',
)
function report(status: AgentStatus) {
  const tmp = file + '.' + process.pid + '.tmp'
  writeFileSync(tmp, JSON.stringify({ ...agent, status }) + '\n')
  renameSync(tmp, file)
}
report(agent.status)
if (command) {
  const child = spawn(command, commandArgs, { stdio: 'inherit', shell: false })
  // Refresh the timestamp for long-running children without overwriting manual
  // status changes from a hook. A crashed wrapper naturally ages out.
  const heartbeat = setInterval(() => {
    const now = new Date()
    try { utimesSync(file, now, now) } catch { /* The user may have removed the snapshot. */ }
  }, 30000)
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal))
  child.once('error', (error: NodeJS.ErrnoException) => {
    console.error('Unable to start harness (' + error.code + ')')
  })
  child.once('close', (code, signal) => {
    clearInterval(heartbeat)
    report(code === 0 ? 'idle' : 'error')
    process.exitCode = signal === 'SIGINT' ? 130 : code === null || code < 0 ? 1 : code
  })
}
