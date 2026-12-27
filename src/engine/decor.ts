import type { Agent, Department } from '../types/agent.ts'

const collections = {
  Dev: [
    ['forge', 'hardhatDuck'],
    ['nova', 'bowDuck'],
    ['byte', 'headphoneDuck'],
    ['flux', 'shadesDuck'],
  ],
  Art: [
    ['pixel', 'palette'],
    ['luna', 'easel'],
    ['iris', 'brushes'],
    ['milo', 'fox'],
  ],
  Management: [
    ['helm', 'wheel'],
    ['echo', 'radio'],
    ['scout', 'camera'],
    ['pip', 'robot'],
  ],
  QA: [
    ['fern', 'sunflower'],
    ['dash', 'raceCar'],
    ['ruby', 'crystals'],
    ['kit', 'handheld'],
  ],
  'Security Reviewer': [
    ['reef', 'aquarium'],
    ['aegis', 'shield'],
    ['finn', 'sailboat'],
    ['tide', 'lighthouse'],
  ],
  Research: [
    ['lyra', 'vinyl'],
    ['cosmo', 'saturn'],
    ['orion', 'telescope'],
    ['vega', 'rocket'],
  ],
} as const satisfies Record<Department, readonly (readonly [string, string])[]>

export type DeskItem = 'globe' | (typeof collections)[Department][number][1]

// A personal keepsake stays on the desk during breaks. Use stable IDs for both
// the resident cast and incoming sessions, independent of seat or display label.
export function deskItem(agent: Agent): DeskItem {
  if (agent.rank === 'ceo') return 'globe'
  const id = agent.id.startsWith('office:') ? agent.id.slice(7) : agent.id
  const options = collections[agent.department]
  for (const [owner, item] of options) if (owner === id) return item
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash, 31) + id.charCodeAt(i)
  return options[(hash >>> 0) % options.length][1]
}
