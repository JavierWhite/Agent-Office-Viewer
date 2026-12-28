import { useState } from 'react'
import { columns, desksPerRoom, order, sides, type Capacity } from '../engine/layout'

function readCapacity(key: string): Capacity {
  const result: Capacity = {}
  try {
    const input = JSON.parse(localStorage.getItem('office.rooms.' + key) || '{}')
    for (const side of sides) {
      const count = columns(input?.[side])
      if (count) result[side] = count
    }
    for (const team of order) {
      const seats = input?.[team]
      if (Number.isSafeInteger(seats) && seats > desksPerRoom && seats % desksPerRoom === 0) result[team] = seats
    }
  } catch {
    // A corrupt local preference must never hide the live roster.
  }
  return result
}

export function useCapacity(live: boolean) {
  const [plans, save] = useState(() => ({ live: readCapacity('live'), demo: readCapacity('demo') }))
  const key = live ? 'live' : 'demo'
  function change(plan: Capacity) {
    try {
      localStorage.setItem('office.rooms.' + key, JSON.stringify(plan))
    } catch {
      // Storage may be disabled. The current session can still reserve rooms.
    }
    save(current => ({ ...current, [key]: plan }))
  }
  return [plans[key], change] as const
}
