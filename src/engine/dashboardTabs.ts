export const tabs = [
  ['/', 'office', 'Office'],
  ['/review', 'check', 'Human Review'],
  ['/hierarchy', 'teams', 'Hierarchy'],
  ['/departments', 'group', 'Departments'],
  ['/models', 'chip', 'Models'],
  ['/stats', 'stats', 'Stats'],
  ['/servers', 'servers', 'Server Room'],
  ['/settings', 'gear', 'Settings'],
] as const

export type TabId = (typeof tabs)[number][0]
export type TabLayout = { order: TabId[]; hidden: TabId[] }
export const layoutKey = 'office.dashboardTabs.v1'
export const defaultLayout: TabLayout = { order: tabs.map(([to]) => to), hidden: [] }

export function readLayout(raw: string | null): TabLayout {
  if (!raw) return defaultLayout
  try {
    const saved = JSON.parse(raw)
    if (!Array.isArray(saved?.order) || !Array.isArray(saved.hidden)) return defaultLayout
    const order = new Set<TabId>()
    for (const path of saved.order) if (defaultLayout.order.includes(path)) order.add(path)
    for (const path of defaultLayout.order) order.add(path)
    // Settings always stays reachable, even after restoring damaged storage.
    return { order: [...order], hidden: [...order].filter(id => id !== '/settings' && saved.hidden.includes(id)) }
  } catch {
    return defaultLayout
  }
}

export function moveTab(layout: TabLayout, from: number, to: number) {
  const order = [...layout.order]
  if (!order[from] || !order[to] || from === to) return layout
  order.splice(to, 0, ...order.splice(from, 1))
  return { ...layout, order }
}

export function toggleTab(layout: TabLayout, id: TabId) {
  if (id === '/settings') return layout
  const hidden = layout.hidden.includes(id) ? layout.hidden.filter(item => item !== id) : [...layout.hidden, id]
  return { ...layout, hidden }
}
