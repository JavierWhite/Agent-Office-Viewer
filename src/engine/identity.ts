import { colorways, type Agent, type AgentGender, type Outfit, type Wardrobe } from '../types/agent.ts'
import { sampleAgents } from '../data/agents.ts'
import designs from '../data/pixelProfiles.json' with { type: 'json' }
import costumes from '../data/cosplay.json' with { type: 'json' }
import { allowsSwatches } from './world/wardrobe.ts'

// These are design choices for the fictional cast, shared across art styles.
const cast = new Map(designs.filter(look => look.id !== 'luna').map((look) => [look.id, look]))
const cosplay = new Map(Object.entries(costumes))
const originals = new Map(sampleAgents.map((agent) => [agent.id, agent]))

export function defaultGender(name: string): AgentGender {
  const key = name.trim().normalize().toLowerCase()
  const preset = cast.get(key)
  if (preset) return preset.male ? 'male' : 'female'
  if (key === 'luna') return 'female'
  // Give any external session label a repeatable avatar without a name lookup service.
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  return (hash ^ (hash >>> 16)) & 1 ? 'male' : 'female'
}

export function genderOf(agent: Agent): AgentGender {
  return agent.gender ?? defaultGender(agent.name)
}

export function isLuna(agent: Agent) {
  return (
    (agent.id === 'luna' || agent.id === 'office:luna') && agent.avatar === 9 && genderOf(agent) === 'female'
  )
}

// The same gate chooses a painted portrait and its Blender design. A visitor
// sharing a name or avatar slot must never borrow a teammate's character.
export function castDesign(agent: Agent) {
  const id = agent.id.replace(/^office:/, '')
  const look = cast.get(id)
  if (look && agent.avatar !== undefined && originals.get(id)?.avatar === agent.avatar &&
      look.male === (genderOf(agent) === 'male')) return look
}

export function castId(agent: Agent) {
  return isLuna(agent) ? 'luna' : castDesign(agent)?.id
}

export function cosplayDesign(agent: Agent) {
  const id = castId(agent)
  if (id) return cosplay.get(id)
}

// Match the short, chin-only cuts in the authored facial hair layer.
const goatees = new Set(['byte', 'scout', 'milo', 'kit', 'cosmo'])
export function beardStyle(agent: Agent) {
  if (agent.beard !== true) return
  const look = castDesign(agent)
  if (look?.male) return goatees.has(look.id) || (look.id === 'finn') ? 'chin' : 'jaw'
}

// A live session can use the same ID as a sample character. Keep their preferences separate.
export function genderKey(agent: Agent, live: boolean) {
  return (live ? 'live:' : 'demo:') + agent.id
}

export function wardrobeKey(agent: Agent, live: boolean) {
  return genderKey(agent, live) + (isLuna(agent) ? ':v4' : '')
}

export function withWardrobe(agent: Agent, saved?: Wardrobe): Agent {
  const look = castDesign(agent)
  const luna = isLuna(agent)
  if (!saved && !luna && !look) return agent
  // A beard-only preference must leave the default department uniform on.
  const requested = saved?.outfit ?? 'team'
  let outfit: Outfit = 'suit'
  if (requested === 'team' && (look || luna)) outfit = 'team'
  else if (requested === 'summer' && luna) outfit = 'summer'
  else if (requested === 'cosplay' && cosplayDesign(agent)) outfit = 'cosplay'
  else if (requested === 'dress' && genderOf(agent) === 'female') outfit = 'dress'
  else if (requested === 'studio' && look?.male) outfit = 'studio'
  const colorway = allowsSwatches(outfit) && saved?.colorway && colorways.includes(saved.colorway)
    ? saved.colorway : 'classic'
  const beard = saved?.beard ?? (look?.id === 'finn')
  return { ...agent, outfit, colorway, beard: !!look?.male && beard === true }
}

export function withGender(agent: Agent, live: boolean, overrides: Record<string, unknown>): Agent {
  const gender = overrides[genderKey(agent, live)]
  return gender === 'male' || gender === 'female' ? { ...agent, gender } : agent
}
