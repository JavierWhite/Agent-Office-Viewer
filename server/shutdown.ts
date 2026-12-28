import type { ChildProcess } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'

// Stop helper processes when the server is told to exit. Node does not end
// children itself, so without this a running CLI would outlive the server.
type Stop = (signal: 'SIGTERM' | 'SIGKILL') => void
const helpers = new Set<Stop>()
const grace = 1500
let stopping = false

// Call again right before a launch that follows an await.
export function assertRunning() {
  if (stopping) throw new Error('The local server is shutting down.')
}
export function onShutdown(stop: Stop) {
  assertRunning()
  helpers.add(stop)
  return () => { helpers.delete(stop) }
}

// A helper spawned with detached: ownGroup leads its own process group, so a
// signal also reaches the tools it started. Windows has no such groups.
export const ownGroup = process.platform !== 'win32'
export function signalTree(child: ChildProcess, signal: 'SIGTERM' | 'SIGKILL' = 'SIGTERM') {
  if (ownGroup && child.pid !== undefined) {
    try { return process.kill(-child.pid, signal) } catch { /* The group has ended. */ }
  }
  return child.kill(signal)
}

function send(targets: Iterable<Stop>, signal: 'SIGTERM' | 'SIGKILL') {
  for (const stop of targets) {
    try { stop(signal) } catch { /* Keep stopping the others. */ }
  }
}
export const helpersActive = () => helpers.size > 0
async function released(limit: number) {
  for (const end = Date.now() + limit; helpers.size && Date.now() < end;) await wait(20)
}
async function stopHelpers() {
  const targets = [...helpers]
  if (!targets.length) return
  send(targets, 'SIGTERM')
  await released(grace)
  // Also reaches descendants that ignored SIGTERM after their parent exited.
  send(targets, 'SIGKILL')
  await released(500)
}
export function handleSignals(close: () => void) {
  function shutdown(code: number) {
    // A second request skips the grace period.
    if (stopping) { send(helpers, 'SIGKILL'); return }
    stopping = true
    void stopHelpers().finally(() => {
      try { close() } finally { process.exit(code) }
    })
  }
  for (const [signal, code] of [['SIGHUP', 129], ['SIGINT', 130], ['SIGTERM', 143]] as const) {
    process.on(signal, () => shutdown(code))
  }
  return shutdown
}
