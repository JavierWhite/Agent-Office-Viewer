import { withWardrobe } from '../engine/identity'
import type { Agent, Outfit } from '../types/agent'

const looks = ['team', 'suit', 'studio', 'dress', 'cosplay', 'summer'] as const

export function PixelWardrobe({ agent, change }: { agent: Agent; change: (outfit: Outfit) => void }) {
  const options = looks.filter(outfit => withWardrobe(agent, { outfit }).outfit === outfit)
  if (options.length < 2) return null
  return <label className="flex items-center justify-between gap-2 text-sm font-semibold">
    Pixel outfit
    <select className="chip" value={agent.outfit} onChange={event => {
      const outfit = options.find(item => item === event.target.value)
      if (outfit) change(outfit)
    }}>
      {options.map(item => <option value={item} key={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
    </select>
  </label>
}
