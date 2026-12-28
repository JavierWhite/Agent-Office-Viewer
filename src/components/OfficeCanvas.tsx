import { useEffect, useMemo, useRef, useState, useLayoutEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { officeFrames } from '../engine/frameStats'
import { monitorInfo } from '../engine/monitor'
import { layout, H, W, type Point, type Capacity } from '../engine/layout.ts'
import type { OfficeService } from '../engine/serverRoom.ts'
import { Activity, hitTarget, type Actor } from '../engine/activity.ts'
import { fit, home, minZoom, zoomLimit, move, gesture, world, type Camera } from '../engine/camera.ts'
import { painter } from '../engine/pixels.ts'
import { daylight, localMinute, type Daylight } from '../engine/daylight.ts'
import { backdrop } from '../engine/office.ts'
import { render } from '../engine/renderer.ts'
import { statuses, type Agent } from '../types/agent.ts'
import { Icon, type IconName } from './Icon'
import { Status } from './Status'

export interface OfficeProps {
  capacity?: Capacity
  zone: string
  services?: readonly OfficeService[]
  agents: Agent[]
  visible: Agent[]
  selected?: string
  screen: boolean
  inspect: (agent?: Agent, screen?: boolean) => void
  paused: boolean
  setPaused: (paused: boolean) => void
}
export type ViewerProps = OfficeProps & { serverLink: ReactNode; light: Daylight }
const center = { x: 0, y: 0 }
export function OfficeCanvas(props: OfficeProps) {
  useLayoutEffect(() => () => officeFrames.cancelSelection(), [])
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer = 0
    function tick() {
      clearTimeout(timer)
      setNow(new Date())
      timer = window.setTimeout(tick, 60000 - Date.now() % 60000)
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  const light = useMemo(() => daylight(localMinute(now, props.zone)), [now, props.zone])
  const serverLink = (
    <Link to="/servers" title="Open server room" aria-label="Open server room"
      className="inline-flex h-[33px] shrink-0 items-center gap-1 rounded-md border border-[var(--edge)] bg-[var(--pale)] px-2 text-xs font-bold hover:bg-[var(--hover)]">
      <Icon name="servers" size={16} />Servers
    </Link>
  )
  return (
    <PixelOffice {...props} light={light} serverLink={serverLink} />
  )
}
function PixelOffice({ light, capacity, agents, visible, selected, screen, inspect, paused, setPaused, services, serverLink }: ViewerProps) {
  const dark = light.night
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const building = useMemo(() => layout(agents, capacity), [agents, capacity])
  const { height, width, left } = building
  const [expanded, expand] = useState(false)
  const [zoom, setZoom] = useState(1)
  const camera = useRef(home)
  const [hoveredScreen, hover] = useState<string>()
  const pointers = useRef(new Map<number, Point>())
  const tap = useRef<Point | null>(null)
  const simulation = useMemo(() => new Activity(), [])
  const actors = useRef<Actor[]>([])
  const elapsed = useRef(0)
  // Desk occupancy, work and streaming status never affect the architecture.
  const plan = JSON.stringify({ rooms: building.rooms, basement: building.basement })
  const scene = useMemo(() => {
    const bg = document.createElement('canvas')
    bg.width = width
    bg.height = height
    const ctx = bg.getContext('2d')!
    const fixed: Pick<typeof building, 'rooms' | 'basement'> = JSON.parse(plan)
    ctx.translate(-left, 0)
    backdrop(painter(ctx), { ...fixed, height, width, left, seats: [], links: [] }, light)
    return bg
  }, [plan, height, width, left, light])

  useLayoutEffect(() => {
    officeFrames.begin('Pixel', performance.now())
    const clear = () => officeFrames.suspend()
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [])

  useLayoutEffect(() => {
    actors.current = simulation.sync(building)
  }, [simulation, building])
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!
    const view = {
      selected,
      dark,
      services,
      monitorId: hoveredScreen ?? (screen ? selected : undefined),
      matches: new Set(visible.map((a) => a.id)),
    }
    let request = 0,
      last = performance.now(),
      due = last
    function tick(now: number) {
      if (!paused) request = requestAnimationFrame(tick)
      // Keep the art at 60 fps even on high-refresh displays.
      if (now + 0.5 < due) return
      due = Math.max(now, due + 1000 / 60)
      const dt = paused ? 0 : Math.min(100, Math.max(0, now - last))
      last = now
      elapsed.current += dt
      actors.current = simulation.advance(dt / 1000)
      render(ctx, scene, building, actors.current, elapsed.current, view)
      officeFrames.draw(performance.now(), actors.current.length > 0, paused, document.hidden)
    }
    tick(last)
    return () => cancelAnimationFrame(request)
  }, [scene, building, simulation, selected, visible, paused, dark, screen, hoveredScreen, services])

  // Pan and zoom only change the display transform. The simulation stays in building pixels.
  function apply(c: Camera) {
    const el = viewport.current!,
      target = canvas.current!
    const size = fit(el.getBoundingClientRect(), height, width)
    const w = size.width * c.zoom,
      h = size.height * c.zoom
    target.style.width = w + 'px'
    target.style.height = h + 'px'
    target.style.left = (el.clientWidth - w) / 2 + c.x * size.width + 'px'
    target.style.top = (el.clientHeight - h) / 2 + c.y * size.height + 'px'
    if (camera.current.zoom !== c.zoom) setZoom(c.zoom)
    camera.current = c
  }
  function local(point: Point) {
    const el = viewport.current!.getBoundingClientRect()
    const size = fit(el, height, width)
    return {
      x: (point.x - el.left - el.width / 2) / size.width,
      y: (point.y - el.top - el.height / 2) / size.height,
    }
  }
  useLayoutEffect(() => {
    const el = viewport.current!
    const resize = new ResizeObserver(() => apply(camera.current))
    resize.observe(el)
    apply(camera.current)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const c = camera.current
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1)
      apply(
        move(
          c,
          c.zoom * Math.exp(-Math.max(-250, Math.min(delta, 250)) * 0.002),
          local({ x: e.clientX, y: e.clientY }), undefined, height, width,
        ),
      )
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('keydown', escape)
    return () => {
      resize.disconnect()
      el.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', escape)
    }
  }, [height, width])
  useLayoutEffect(() => {
    if (!selected) return
    const a = actors.current.find((a) => a.seat.agent.id === selected)
    if (!a) return
    const c = camera.current
    const x = (((screen ? a.seat.x + 14 : a.x) - left) / width - 0.5) * c.zoom,
      y = ((screen ? a.seat.y + 40 : a.y - 30) / height - 0.5) * c.zoom
    if (Math.abs(c.x + x) > 0.46 || Math.abs(c.y + y) > 0.45)
      apply(move(c, c.zoom, center, { x: -x - c.x, y: -y - c.y }, height, width))
  }, [selected, screen, height, width, left])
  function at(pt: Point) {
    return hitTarget(building, actors.current, world(camera.current, local(pt), height, width, left))
  }
  function start(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = { x: e.clientX, y: e.clientY }
    pointers.current.set(e.pointerId, pt)
    tap.current = pointers.current.size === 1 ? pt : null
    e.currentTarget.removeAttribute('title')
    e.currentTarget.style.cursor = 'grabbing'
  }
  function drag(e: React.PointerEvent<HTMLDivElement>) {
    const points = pointers.current
    const pt = { x: e.clientX, y: e.clientY }
    if (!points.has(e.pointerId)) {
      if (!points.size) {
        const target = at(pt)
        const agent = target?.agent
        e.currentTarget.style.cursor = agent ? 'pointer' : 'grab'
        hover(target?.screen ? agent?.id : undefined)
        e.currentTarget.title = target?.screen
          ? monitorInfo(target.agent).title
          : agent
            ? [agent.name, agent.role, agent.runtimeStatus ?? agent.status, agent.tool].filter(Boolean).join(' · ')
            : ''
      }
      return
    }
    if (tap.current && Math.hypot(pt.x - tap.current.x, pt.y - tap.current.y) < 5) return
    tap.current = null
    const before = gesture(points)
    points.set(e.pointerId, pt)
    const after = gesture(points)
    const c = camera.current
    apply(
      move(
        c,
        before.distance ? (c.zoom * after.distance) / before.distance : c.zoom,
        local(before.center),
        local(after.center), height, width,
      ),
    )
  }
  function end(e: React.PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(e.pointerId)) return
    if (!pointers.current.size) e.currentTarget.style.cursor = 'grab'
    if (
      tap.current &&
      e.type === 'pointerup' &&
      Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) < 5
    ) {
      const target = at(tap.current)
      inspect(target?.agent, target?.screen)
      if (target) expand(false)
    }
    tap.current = null
  }
  function adjust(step: number) {
    apply(move(camera.current, camera.current.zoom + step * Math.max(1, camera.current.zoom / 4), center, undefined, height, width))
  }
  function key(e: React.KeyboardEvent) {
    const c = camera.current
    switch (e.key) {
      case '+':
      case '=':
        adjust(0.25)
        break
      case '-':
        adjust(-0.25)
        break
      case '0':
      case 'Home':
        apply(home)
        break
      case 'ArrowLeft':
        apply(move(c, c.zoom, center, { x: 0.09, y: 0 }, height, width))
        break
      case 'ArrowRight':
        apply(move(c, c.zoom, center, { x: -0.09, y: 0 }, height, width))
        break
      case 'ArrowUp':
        apply(move(c, c.zoom, center, { x: 0, y: 0.09 }, height, width))
        break
      case 'ArrowDown':
        apply(move(c, c.zoom, center, { x: 0, y: -0.09 }, height, width))
        break
      default:
        return
    }
    e.preventDefault()
  }
  function tool(icon: IconName, title: string, onClick: () => void, disabled = false) {
    return (
      <button className="icon-btn" aria-label={title} title={title} onClick={onClick} disabled={disabled}>
        <Icon name={icon} />
      </button>
    )
  }
  return (
    <section className={'scene panel' + (expanded ? ' expanded' : '')}>
      <div
        className="viewport"
        style={expanded ? undefined : { width: '100%', aspectRatio: Math.max(W / H, Math.min(width / height, 3)), minHeight: 200 }}
        tabIndex={0}
        ref={viewport}
        role="region"
        aria-label="Office building. Drag or use arrow keys to pan, scroll or press plus and minus to zoom, Home to fit. Select a monitor for the Screen tab."
        onKeyDown={key}
        onPointerDown={start}
        onPointerMove={drag}
        onPointerLeave={() => hover(undefined)}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
      >
        <canvas
          width={width}
          height={height}
          style={{ imageRendering: 'pixelated' }}
          ref={canvas}
          aria-label="Six teams, break room, executive office and basement server room"
        />
      </div>
      <div className="scene-foot">
        <div className="legend">
          {statuses.map((s) => (
            <Status value={s} key={s} />
          ))}
        </div>
        <div className="tools">
          {serverLink}
          {tool(paused ? 'play' : 'pause', paused ? 'Resume animation' : 'Pause animation', () =>
            setPaused(!paused),
          )}
          <div className="zoom">
            {tool('minus', 'Zoom out', () => adjust(-0.25), zoom <= minZoom)}
            <button aria-label="Reset zoom" title="Fit building" onClick={() => apply(home)}>
              {Math.round(zoom * 100)}%
            </button>
            {tool('plus', 'Zoom in', () => adjust(0.25), zoom >= zoomLimit(height, width))}
          </div>
          {tool(expanded ? 'shrink' : 'expand', expanded ? 'Exit expanded view' : 'Expand office', () =>
            expand(!expanded),
          )}
        </div>
      </div>
    </section>
  )
}
