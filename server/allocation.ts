import { atlas, crew, type Member } from '../src/data/crew.ts'
import { localModel, managerModel, type Allocation } from '../src/types/atlas.ts'
import { object, parse } from './session.ts'

export function roster(team: Member[]) {
  return crew.filter((a) => team.some((lead) => a === lead || a.parentAgentId === lead.id))
}

export function routingPrompt(team: Member[], models: string[]) {
  const people = roster(team)
  return [
    'You are also the model scheduler. Only assign briefs to the listed leads, who delegate to their own specialists.',
    'Add a top-level "routes" object to your JSON. For EVERY person below, including workers, map their exact name to [model, effort].',
    'Example format: "routes":{"Forge":["' +
      localModel +
      '","medium"]}. Use exactly these local model IDs: ' +
      JSON.stringify(models) +
      '.',
    'Choose effort low, medium or high for each role. Optimize quality and time on one GPU. Prefer ' +
      localModel +
      ' for Claude Code lead planning due to JSON compatibility. Favor small models for reviews. Group similar work on the same model to avoid model swapping. Reserve larger coding models for complex implementation work.',
    'People to route: ' + people.map((a) => a.name + ' (' + a.role + ')').join(', '),
  ].join('\n')
}

export function allocations(raw: string, team: Member[], models: string[]) {
  const routes = object(parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)).routes)
  const result: Record<string, Allocation> = { [atlas.id]: { model: managerModel, effort: 'high' } }
  for (const person of roster(team)) {
    const route = routes[person.name]
    if (!Array.isArray(route)) return
    const [model, effort] = route
    if (!models.includes(model)) return
    if (effort !== 'low' && effort !== 'medium' && effort !== 'high') return
    result[person.id] = { model, effort }
  }
  return result
}

export const effortGuide = {
  low: 'Do a quick focused check of your assigned point.',
  medium: 'Check the assignment and its main edge case before responding.',
  high: 'Thoroughly check correctness, integration and edge cases before returning your concise answer.',
}
