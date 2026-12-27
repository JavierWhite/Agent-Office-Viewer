import { aisle, FLOOR, LIFT } from '../layout.ts'
import type { Actor } from '../activity.ts'

// One metre equals 26 layout pixels along the corridor. Use room 0 as the datum.
export const storey = 3.8
export const worldX = (x: number) => (x - LIFT) / 26
export const floorY = (floor: number) => -floor * storey
export const worldY = (y: number) => floorY((y - aisle(0)) / FLOOR)
export const chairZ = -0.62
export const aisleZ = 1.62

export function placement(a: Actor) {
  const seated = a.action === 'typing' || a.action === 'resting'
  const coffee = a.action === 'coffee'
  const y = worldY(a.y)
  const walking = a.action === 'walking'
  return {
    x: worldX(a.x),
    y: a.action === 'riding' ? Math.min(y, 0) : Math.round(y / storey) * storey,
    z: seated ? chairZ : coffee ? -0.12 : aisleZ,
    yaw: seated ? 0.19 : (walking ? Math.PI / 2 : coffee || a.action === 'talking' ? 0.85 : 0.3) * a.facing,
    seated,
  }
}

// Aisle coordinates in the pixel simulation omit room depth. Route through the
// gap to the right of the chair on entry and exit, never through the desktop.
export class WalkPath {
  private waypoints: { x: number; z: number }[] = []
  private seated: boolean
  x: number
  y: number
  z: number
  yaw: number

  constructor(actor: Actor) {
    const p = placement(actor)
    this.seated = p.seated
    this.x = p.x
    this.y = p.y
    this.z = p.z
    this.yaw = p.yaw
  }
  advance(actor: Actor, seconds: number) {
    const p = placement(actor)
    if (this.seated !== p.seated) {
      this.seated = p.seated
      const gap = worldX(actor.seat.x - 7) + (actor.seat.index === -1 ? 2.06 : 1.49)
      const steps = [
        { x: gap, z: chairZ },
        { x: gap, z: aisleZ },
      ]
      this.waypoints = p.seated ? steps.reverse() : steps
    }
    const lift = actor.action === 'riding'
    if (lift || Math.abs(this.y - p.y) > storey * 0.5) {
      this.waypoints = []
      this.x = p.x
      this.z = p.z
    }
    this.y = p.y
    let budget = seconds * 3.72
    let desired = p.yaw
    while (budget > 0) {
      const next = this.waypoints[0] ?? p
      const dx = next.x - this.x,
        dz = next.z - this.z
      const distance = Math.hypot(dx, dz)
      if (distance > budget) {
        this.x += (dx * budget) / distance
        this.z += (dz * budget) / distance
        desired = Math.atan2(dx, dz)
        break
      }
      this.x = next.x
      this.z = next.z
      budget -= distance
      if (!this.waypoints.length) break
      this.waypoints.shift()
    }
    const delta = desired - this.yaw
    this.yaw += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-seconds * 13))
    return this.waypoints.length || Math.hypot(p.x - this.x, p.z - this.z) > 0.02 ? 'walking' : actor.action
  }
}
