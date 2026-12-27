import { useLayoutEffect, useRef } from 'react'
import { character } from '../engine/characters'
import { castId } from '../engine/identity'
import { painter } from '../engine/pixels'
import { teamClass, type Agent } from '../types/agent'

// Optional, sanitized local images are matched only to the built-in fictional roster.
const images = import.meta.glob<string>('../private-portraits/*.png', { query: '?url', eager: true, import: 'default' })

export function Portrait({ agent, size = 36, pixel = false }: { agent: Agent; size?: number; pixel?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const id = castId(agent)
  const src = !pixel && id && images['../private-portraits/' + id + '.png']
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 32, 32)
    character(painter(ctx), 16, 5, agent)
  }, [agent, src])
  const className = 'portrait ' + teamClass(agent.department)
  const badge = size <= 40 && (id === 'flux' || id === 'finn') ? id.slice(0, 2).toUpperCase() : undefined
  const style = { width: '100%', height: '100%', display: 'block', borderRadius: 'inherit' }
  return <span aria-hidden="true" className={className} data-monogram={badge} style={{ width: size, height: size, display: 'block' }}>
    {src
      ? <img alt="" style={{ ...style, objectFit: 'cover' }} src={src} />
      : <canvas ref={ref} width={32} height={32} style={{ ...style, imageRendering: 'pixelated' }} />}
  </span>
}
