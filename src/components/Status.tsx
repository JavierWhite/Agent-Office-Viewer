import type { AgentStatus, RuntimeStatus } from '../types/agent'

export function Status({ value, runtime }: { value: AgentStatus; runtime?: RuntimeStatus }) {
  return (
    <span className={'status ' + (runtime === 'stale' || runtime === 'unknown' ? 'waiting' : value)}>
      <i />
      {runtime ?? value}
    </span>
  )
}
