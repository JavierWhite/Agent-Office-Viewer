import { useSearchParams } from 'react-router-dom'
import { sampleAgents } from '../data/agents'
import { withWardrobe } from '../engine/identity'
import { Portrait } from './Portrait'
import { PixelWardrobe } from './PixelWardrobe'

const looks = ['team', 'suit', 'studio', 'dress', 'cosplay', 'summer'] as const

export function PortraitStudy() {
  const [params, update] = useSearchParams()
  const person = sampleAgents.find(agent => agent.id === params.get('portrait'))
  const outfit = looks.find(item => item === params.get('outfit'))
  const agent = person && withWardrobe(person, { outfit })
  return <main className="panel mx-auto my-8 max-w-sm p-5 space-y-5">
    <a className="underline" href="/">Return to Agent Office</a>
    <h1 className="display text-2xl">Pixel wardrobe</h1>
    <label className="flex justify-between items-center">Resident
      <select className="chip" value={person?.id ?? ''} onChange={e => update({ portrait: e.target.value })}>
        {!person && <option value="" disabled>Choose a resident</option>}
        {sampleAgents.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {agent && <>
      <div className="flex justify-center"><Portrait agent={agent} size={224} pixel /></div>
      <PixelWardrobe agent={agent} change={next => update({ portrait: agent.id, outfit: next })} />
    </>}
    <p>This preview leaves the office wardrobe unchanged.</p>
  </main>
}
