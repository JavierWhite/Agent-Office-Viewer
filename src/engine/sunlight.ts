import { LEFT, RIGHT, type Building } from './layout.ts'
import { roomTheme } from './roomThemes.ts'

export const sunPresets = { Morning: 540, Midday: 750, 'Late afternoon': 990 }
export const windows = ['cafe', 'atlas', 'cyberpunk', 'art'] as const
export type Opening = typeof windows[number]

// Generic solar day from 06:30 to 18:30. Slopes point FROM a receiver
// to the sun, per metre towards the glazing. Zero yaw faces solar noon.
export function sunPath(minute: number, orientation = 0) {
  const turn = (minute - 750) / 360
  const altitude = Math.max(0, Math.cos(turn * Math.PI / 2)) * 0.812
  const azimuth = turn * 1.24 - orientation
  const incidence = Math.cos(azimuth)
  if (Math.abs(turn) >= 1 || incidence < 1e-6) return { dx: 0, dy: 0, strength: 0 }
  return {
    dx: Math.tan(azimuth),
    dy: Math.tan(altitude) / incidence,
    strength: Math.min(1, altitude * 3) * Math.sqrt(incidence),
  }
}

export function glazing(b: Building, floor: number, left: boolean, x = left ? LEFT : RIGHT): Opening | undefined {
  if (!floor) return left ? 'cafe' : 'atlas'
  if (floor >= b.basement) return
  const room = b.rooms.find(r => r.floor === floor && r.x === x)
  if (!room) return 'cafe'
  if (room.team === 'Art') return 'art'
  if (roomTheme(room).kind === 'cyberpunk') return 'cyberpunk'
}

// Mirror the rear mullions, shelf and rack occlusion and pointed Art windows
// from world/themes.ts. The other rear walls and the lift transmit no sun.
export function aperture(kind: Opening, x: number, y: number) {
  if (kind === 'art') {
    const dx = Math.min(Math.abs(x), Math.abs(Math.abs(x) - 3.191))
    return dx < 0.63 && y > 1.18 && y < 3.15 - dx && Math.abs(dx - 0.53) > 0.05
  }
  const edge = kind === 'atlas' ? 4.25 : kind === 'cyberpunk' ? 4.72 : 5.58
  if (Math.abs(x) >= edge || y <= 1.216 || y >= 3.32 || (kind === 'cafe' && x < -0.88)) return false
  const bar = Math.round(x / 1.881)
  return bar === 0 || Math.abs(x - bar * 1.881) > 0.06
}
