import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { daylight, localMinute } from '../engine/daylight'
import { drawClockScene } from '../engine/clockScene'
import { Icon } from './Icon'
import { validZone } from '../engine/timeZones'
import { ZonePicker } from './ZonePicker'

export function savedZone() {
  const zone = localStorage.getItem('office.timezone') ?? ''
  return validZone(zone) ? zone : ''
}

export function OfficeClock({ zone, setZone }: { zone: string; setZone: (value: string) => void }) {
  const [time, update] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => update(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  const scene = useRef<HTMLCanvasElement>(null)
  const minute = localMinute(time, zone)
  const light = daylight(minute)
  useLayoutEffect(() => {
    const context = scene.current?.getContext('2d')
    if (context) drawClockScene(context, minute)
  }, [minute])
  const clock = new Intl.DateTimeFormat(undefined, {
    timeZone: zone || undefined, hour: 'numeric', minute: '2-digit', second: '2-digit',
  })
  return (
    <ZonePicker zone={zone} setZone={setZone}>
      <canvas width="84" height="46" aria-hidden="true" ref={scene} />
      <time className="office-clock" dateTime={time.toISOString()} title={light.phase + ' · ' + clock.resolvedOptions().timeZone}>
        <strong><Icon name={light.night ? 'moon' : 'sun'} size={13} />{clock.format(time)}</strong>
        <small>{light.phase} · {(zone || clock.resolvedOptions().timeZone).split('/').pop()?.replaceAll('_', ' ')}</small>
      </time>
    </ZonePicker>
  )
}
