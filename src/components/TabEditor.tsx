import { useState } from 'react'
import { defaultLayout, moveTab, toggleTab, type TabId } from '../engine/dashboardTabs'
import type { useDashboardTabs } from '../hooks/useDashboardTabs'
import { Icon } from './Icon'

export function TabEditor({ layout, ordered, save, error, visible }: ReturnType<typeof useDashboardTabs>) {
  const [drag, start] = useState<TabId>()
  const [target, hover] = useState<TabId>()
  const [status, announce] = useState('')
  function move(from: number, to: number) {
    const next = moveTab(layout, from, to)
    if (next === layout) return
    save(next)
    announce(ordered[from][2] + ' moved to position ' + (to + 1) + '.')
  }
  function clear() {
    start(undefined)
    hover(undefined)
  }
  function rowAt(x: number, y: number) {
    const path = document.elementFromPoint(x, y)?.closest('.tab-editor li')?.getAttribute('data-tab')
    return layout.order.find(id => id === path)
  }
  return <section className="panel tab-editor">
    <div className="panel-head">
      <h2>Dashboard tabs</h2>
      <button type="button" onClick={() => { save(defaultLayout); announce('Default tabs restored.') }}>
        <Icon name="recover" size={15} /> Reset
      </button>
    </div>
    <p>Drag the handle or use the arrows to reorder. Hidden pages still open from links. Changes save on this device.</p>
    <div className="tab-summary"><span>{visible.length} visible</span><span>{layout.hidden.length} hidden</span></div>
    <ol aria-label="Dashboard tab order">
      {ordered.map(([id, icon, label], i) => {
        const hidden = layout.hidden.includes(id)
        return <li key={id} data-tab={id} data-hidden={hidden} data-target={!!drag && target === id && drag !== id}
          onPointerDown={e => {
            if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element) || e.target.closest('button')) return
            // Keep normal touch scrolling everywhere except the grip.
            if (e.pointerType === 'touch' && !e.target.closest('.tab-grip')) return
            e.currentTarget.setPointerCapture(e.pointerId)
            start(id)
          }}
          onPointerMove={e => {
            if (drag === id && e.isPrimary) hover(rowAt(e.clientX, e.clientY))
          }}
          onPointerUp={e => {
            if (drag !== id || !e.isPrimary) return
            const dest = rowAt(e.clientX, e.clientY)
            if (dest) move(i, layout.order.indexOf(dest))
            clear()
          }}
          onPointerCancel={clear} onLostPointerCapture={clear}>
          <span className="tab-grip" aria-hidden="true"><Icon name="move" size={15} /></span>
          <Icon name={icon} size={17} />
          <strong>{label}</strong>
          <button type="button" className="icon-btn" aria-label={'Move ' + label + ' up'} disabled={!i}
            onClick={() => move(i, i - 1)}><Icon name="down" size={17} /></button>
          <button type="button" className="icon-btn" aria-label={'Move ' + label + ' down'} disabled={i === ordered.length - 1}
            onClick={() => move(i, i + 1)}><Icon name="down" size={17} /></button>
          {id === '/settings' ? <small>Always on</small> :
            <button type="button" aria-label={(hidden ? 'Show ' : 'Hide ') + label}
              onClick={() => {
                save(toggleTab(layout, id))
                announce(label + (hidden ? ' shown.' : ' hidden.'))
              }}>{hidden ? 'Show' : 'Hide'}</button>}
        </li>
      })}
    </ol>
    <span className="sr-only" role="status">{status}</span>
    {error && <p role="alert">{error}</p>}
  </section>
}
