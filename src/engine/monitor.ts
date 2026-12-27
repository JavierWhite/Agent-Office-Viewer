import type { Agent } from '../types/agent.ts'

export function monitorInfo(agent: Agent) {
  const harness = agent.harness.trim() || 'Unknown harness'
  const software = agent.tool?.trim()
  // An internal CLI turn does not identify any separate desktop application.
  const app = software && software.toLowerCase() !== harness.toLowerCase() ? software : undefined
  const current = agent.runtimeStatus ? agent.runtimeStatus === 'running' : agent.status === 'working'
  const application = app ? (current ? app : 'Last · ' + app) : current && software ? 'CLI session' : 'Not reported'
  const model = agent.model.trim() || 'Unknown model'
  const title = [agent.name, agent.runtimeStatus ?? agent.status, harness, 'App: ' + application, model, agent.modelType].join(' · ')
  return { harness, application, model, title }
}
