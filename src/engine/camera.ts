import { H, W, type Point } from './layout.ts'

export interface Camera extends Point {
  zoom: number
}
export interface Size {
  width: number
  height: number
}
export const home: Camera = { zoom: 1, x: 0, y: 0 }
export const minZoom = 0.5,
  maxZoom = 6
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))

// Offsets are fractions of the fitted canvas, so a resize keeps the same focal point.
export function fit(view: Size, height: number, width = W): Size {
  const scale = Math.min(view.width / width, view.height / height)
  return { width: width * scale, height: height * scale }
}
export const zoomLimit = (height: number, width = W) => maxZoom * Math.max(1, height / H, width / W)

export function move(c: Camera, zoom: number, from: Point, to: Point = from, height = H, width = W): Camera {
  zoom = clamp(zoom, minZoom, zoomLimit(height, width))
  const limit = Math.abs(zoom - 1) / 2 + 0.12
  const ratio = zoom / c.zoom
  return {
    zoom,
    x: clamp(to.x - (from.x - c.x) * ratio, -limit, limit),
    y: clamp(to.y - (from.y - c.y) * ratio, -limit, limit),
  }
}
export function world(c: Camera, point: Point, height: number, width = W, left = 0): Point {
  return { x: ((point.x - c.x) / c.zoom + 0.5) * width + left, y: ((point.y - c.y) / c.zoom + 0.5) * height }
}
export function gesture(pointers: Map<number, Point>) {
  const [a, b] = pointers.values()
  return b
    ? { center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(b.x - a.x, b.y - a.y) }
    : { center: a, distance: 0 }
}
