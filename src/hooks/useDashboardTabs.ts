import { useEffect, useState } from 'react'
import { defaultLayout, layoutKey, readLayout, tabs, type TabLayout } from '../engine/dashboardTabs'

export function useDashboardTabs() {
  const [layout, setLayout] = useState(() => {
    try { return readLayout(localStorage.getItem(layoutKey)) } catch { return defaultLayout }
  })
  const [error, warn] = useState('')
  useEffect(() => {
    function sync(e: StorageEvent) {
      if ((e.key === layoutKey || e.key === null) && e.storageArea === localStorage) {
        setLayout(readLayout(e.newValue))
        warn('')
      }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  function save(next: TabLayout) {
    setLayout(next)
    try {
      localStorage.setItem(layoutKey, JSON.stringify(next))
      warn('')
    } catch {
      warn('The layout changed for this window only. Browser storage is unavailable.')
    }
  }
  const ordered = layout.order.map(id => tabs.find(([path]) => path === id)!)
  return { layout, ordered, visible: ordered.filter(([id]) => !layout.hidden.includes(id)), save, error }
}
