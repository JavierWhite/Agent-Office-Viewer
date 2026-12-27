import { daylight, localMinute } from '../engine/daylight'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { findPlaces, locationOf, type places } from '../engine/timeZones'
import { Icon } from './Icon'
import { WorldMap } from './WorldMap'
import './zones.css'

interface Props {
  zone: string
  setZone: (value: string) => void
  children?: ReactNode
}

function ZoneMenu({ zone, setZone, dismiss }: Props & { dismiss: () => void }) {
  const [value, select] = useState(zone)
  const [query, search] = useState('')
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone
  const active = locationOf(value || device)
  const results = findPlaces(query)
  const fmt = new Intl.DateTimeFormat(undefined, {
    timeZone: value || device, hour: 'numeric', minute: '2-digit', timeZoneName: 'longOffset',
  })
  function pick(p: typeof places[number]) {
    select(p.zone)
    search('')
  }
  return (
    <>
      <div className="zone-head">
        <strong>Time zone</strong>
        <button type="button" onClick={() => select('')} aria-pressed={!value} title={device}>Device</button>
        <button type="button" onClick={() => select('UTC')} aria-pressed={value === 'UTC'}>UTC</button>
        <button type="button" aria-label="Close time zones" onClick={dismiss}><Icon name="close" size={16} /></button>
      </div>
      <WorldMap active={active} choose={pick} />
      <p>Pick the nearest city. Zoom in for a closer look.</p>
      <input type="search" aria-label="Search time zones" placeholder="Search city, country or time zone"
        autoComplete="off" value={query} onChange={e => search(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && results[0]) pick(results[0]) }} />
      {query.trim() && <div className="zone-results">
        {!results.length && <p>No matching city. Try a country name.</p>}
        {results.map(p => <button key={p.zone} type="button" onClick={() => pick(p)}>
          <b>{p.city}</b> {p.country}
        </button>)}
      </div>}
      <div className="zone-summary">
        <div aria-live="polite">
          <strong>{!value && 'Device · '}{(value || device).replaceAll('_', ' ')}</strong>
          <small>{fmt.format(new Date())} · {daylight(localMinute(new Date(), value)).phase}</small>
        </div>
        <button type="button" onClick={() => setZone(value)}>Apply</button>
      </div>
    </>
  )
}

export function ZonePicker({ zone, setZone, children }: Props) {
  const id = useId()
  const anchor = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, show] = useState(false)
  function close() {
    menu.current?.hidePopover()
    anchor.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    function position() {
      const box = anchor.current!.getBoundingClientRect()
      const popup = menu.current!
      const x = box.left + box.width / 2 - popup.offsetWidth / 2
      popup.style.left = Math.max(8, Math.min(x, document.documentElement.clientWidth - popup.offsetWidth - 8)) + 'px'
      popup.style.top = Math.max(8, Math.min(box.bottom + 8, window.innerHeight - popup.offsetHeight - 8)) + 'px'
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(menu.current!)
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
    }
  }, [open])
  return (
    <>
      <button ref={anchor} type="button" className={children ? 'clock-trigger' : 'zone-trigger'}
        aria-label={children ? 'Change clock time zone' : 'Clock time zone'}
        popoverTarget={id} aria-expanded={open} aria-haspopup="dialog">
        {children ?? <>Clock time zone<small>{zone || 'Device'}</small><Icon name="down" size={15}/></>}
      </button>
      <div id={id} ref={menu} role="dialog" aria-label="Choose time zone" className="zone-menu"
        popover="auto" onToggle={e => show(e.newState === 'open')} onKeyDown={e => e.stopPropagation()}>
        {open && <ZoneMenu zone={zone} setZone={v => { setZone(v); close() }} dismiss={close} />}
      </div>
    </>
  )
}
