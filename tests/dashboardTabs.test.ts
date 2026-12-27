import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defaultLayout, moveTab, readLayout, tabs, toggleTab } from '../src/engine/dashboardTabs.ts'

test('saved layout preserves current routes, removes obsolete IDs and keeps Settings accessible', () => {
  assert.deepEqual(readLayout('bad'), defaultLayout)
  const saved = readLayout(JSON.stringify({ order: ['/stats', '/ghost', '/stats'], hidden: ['/ghost', '/settings', '/stats'] }))
  assert.deepEqual(saved.hidden, ['/stats'])
  assert.equal(saved.order[0], '/stats')
  assert.deepEqual(new Set(saved.order), new Set(tabs.map(([id]) => id)))
  assert.equal(toggleTab(saved, '/settings'), saved)
})

test('reordering, hiding, restoring and bounds checks leave the default dashboard intact', () => {
  const layout = moveTab(defaultLayout, 1, 0)
  assert.equal(layout.order[0], '/review')
  assert.equal(defaultLayout.order[0], '/')
  assert.equal(moveTab(layout, -1, 1), layout)
  assert.equal(moveTab(layout, 0, layout.order.length), layout)
  const saved = readLayout(JSON.stringify(toggleTab(layout, '/review')))
  assert.deepEqual(saved.hidden, ['/review'])
  assert.deepEqual(toggleTab(saved, '/review'), layout)
})
