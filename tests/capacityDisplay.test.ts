import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { sampleAgents } from '../src/data/agents.ts'

test('Settings reloads each mode’s minimum independently of occupied Dev rooms', async t => {
  const vite = await createServer({
    configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => vite.close())
  const { Settings } = await vite.ssrLoadModule('/src/components/Settings.tsx') as typeof import('../src/components/Settings.tsx')
  const { useDashboardTabs } = await vite.ssrLoadModule('/src/hooks/useDashboardTabs.ts') as typeof import('../src/hooks/useDashboardTabs.ts')
  const { useCapacity } = await vite.ssrLoadModule('/src/hooks/useCapacity.ts') as typeof import('../src/hooks/useCapacity.ts')
  const { useAtlas } = await vite.ssrLoadModule('/src/hooks/useAtlas.ts') as typeof import('../src/hooks/useAtlas.ts')
  const saved = new Map([['office.rooms.live', '{"Dev":8}'], ['office.rooms.demo', '{"Dev":12}']])
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: (key: string) => saved.get(key) ?? null },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })

  function Page({ live, count }: { live: boolean; count: number }) {
    const [capacity, setCapacity] = useCapacity(live)
    const agents = Array.from({ length: count }, (_, i) => ({ ...sampleAgents[2], id: 'dev-' + i }))
    return createElement(MemoryRouter, {}, createElement(Settings, {
      session: null, navigation: useDashboardTabs(), configureSession() {}, live, agents, capacity, setCapacity, office: useAtlas(false), zone: 'UTC', setZone() {},
      connection: { live, sources: [], enabled: ['Codex'], selectSources() {}, range: 'day',
        loading: false, error: '', connect() {} },
    }))
  }

  // Each server render mounts fresh hooks, just as a page reload reads the stored plan again.
  for (const [live, minimum] of [[true, 2], [false, 3]] as const) {
    for (const count of [4, 13, 4]) {
      const html = renderToStaticMarkup(createElement(Page, { live, count }))
      assert.ok(html.includes('Session feeds') && html.includes('Plugins, MCP'))
      assert.equal(html.includes('Manage agent'), live)
      assert.equal(html.includes('Switch to Live'), !live)
      const control = html.split('aria-label="Dev minimum rooms"')[1]?.split('</div>')[0]
      assert.equal(control?.match(/<span>(.*?)<\/span>/)?.[1], String(minimum))
      const desks = count === 13 ? 16 : minimum * 4
      assert.ok(html.includes('<strong>Dev</strong><small>' + count + ' of ' + desks + ' assigned</small>'))
    }
  }
})
