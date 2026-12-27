import type { Paint } from './pixels.ts'
import { randomSequence } from './pixels.ts'

// A 120 × 40 landscape shared by the pixel wall and the 3D display surface.
// These drawings are decorative. They never use real addresses or incident counts.
export type Rect = Paint['rect']
type Point = [number, number]

function polygon(r: Rect, points: Point[], color: string) {
  const rows = points.map(p => p[1])
  for (let y = Math.min(...rows); y < Math.max(...rows); y++) {
    const edges: number[] = []
    for (let i = 0; i < points.length; i++) {
      const [a, b] = points[i], [c, d] = points[(i + 1) % points.length]
      if ((b > y) !== (d > y)) edges.push(Math.round(a + (y - b) * (c - a) / (d - b)))
    }
    edges.sort((a, b) => a - b)
    for (let i = 0; i < edges.length; i += 2) {
      const start = Math.max(0, edges[i])
      const end = Math.min(120, edges[i + 1])
      if (end > start) r(start, y, end - start, 1, color)
    }
  }
}

const continents: Point[][] = [
  [[4, 7], [13, 5], [18, 6], [24, 4], [30, 6], [27, 10], [31, 11], [35, 7], [41, 10], [34, 13], [29, 14], [26, 17], [23, 17], [25, 21], [21, 19], [15, 13], [15, 9], [9, 8], [5, 11]],
  [[32, 3], [46, 2], [43, 6], [37, 8]],
  [[25, 20], [32, 20], [39, 24], [35, 28], [34, 31], [29, 37], [29, 30], [26, 26], [23, 23]],
  [[52, 16], [58, 14], [65, 16], [69, 21], [74, 21], [70, 25], [64, 33], [61, 33], [59, 25], [53, 25], [49, 21]],
  [[49, 12], [53, 12], [58, 9], [60, 6], [66, 5], [62, 10], [72, 6], [82, 4], [94, 5], [98, 7], [115, 6], [108, 10], [104, 9], [101, 14], [96, 16], [92, 21], [89, 19], [89, 23], [84, 19], [80, 22], [78, 17], [73, 16], [74, 20], [68, 17], [66, 13], [62, 15], [58, 13], [52, 15]],
  [[93, 29], [98, 27], [103, 28], [105, 26], [109, 33], [104, 35], [100, 32], [93, 33]],
]
const hubs: Point[] = [[18, 13], [30, 23], [59, 11], [64, 24], [81, 15], [98, 14], [102, 31]]
export function networkMap(r: Rect, seed: number) {
  r(0, 0, 120, 40, '#061627')
  for (let y = 4; y < 40; y += 5) r(0, y, 120, 1, '#0c3046')
  for (let x = 4; x < 120; x += 8) r(x, 0, 1, 40, '#103147')
  const land = ['#247895', '#218289', '#355797'][seed % 3]
  for (const shape of continents) polygon(r, shape, land)
  for (const [x, y] of [[101, 16], [46, 8], [90, 24], [94, 25], [99, 25], [74, 29], [113, 35], [44, 12]])
    r(x, y, 2, 2, land)
  const routes = [[0, 2], [0, 1], [1, 3], [2, 4], [3, 5], [5, 6]]
  if (seed % 2) routes.splice(2, 2, [1, 2], [2, 5])
  for (const [from, to] of routes) {
    const [x, y] = hubs[from], [a, b] = hubs[to]
    for (let u = x; u < a; u++) {
      const t = (u - x) / (a - x)
      const v = Math.round(y + (b - y) * t - Math.min(8, (a - x) * .22) * 4 * t * (1 - t))
      r(u, v, 1, 1, '#68f6f5')
    }
  }
  hubs.forEach(([x, y], i) => {
    const hot = (i + seed) % 3 === 0
    const c = hot ? '#ff8764' : '#7afff8'
    r(x - 2, y, 5, 1, c)
    r(x, y - 2, 1, 5, c)
    r(x - 1, y - 1, 3, 3, '#102d49')
    r(x, y, 1, 1, hot ? '#ffde83' : '#edffff')
  })
}

export function gameLevel(r: Rect, seed: number) {
  const dusk = seed % 2 === 1
  const rand = randomSequence(291 + seed)
  r(0, 0, 120, 40, dusk ? '#32235c' : '#3064ae')
  for (let i = 0; i < 4; i++)
    r(0, 7 + i * 7, 120, 7, (dusk ? ['#673c94', '#b455ad', '#f27e93', '#ffbc77'] : ['#3c92cd', '#60c6df', '#92e4df', '#e9fff2'])[i])
  for (let i = 0; i < 8; i++) {
    const x = 3 + rand(102), y = 2 + rand(14)
    r(x, y, 11, 2, '#ffeddc')
    r(x + 3, y - 2, 5, 3, '#fffaf8')
  }
  for (let x = -8; x < 120; x += 16) {
    const y = 10 + rand(14)
    polygon(r, [[x, 33], [x + 12, y], [x + 26, 33]], dusk ? '#72488e' : '#378f9d')
    polygon(r, [[x + 12, y], [x + 26, 33], [x + 13, 33]], dusk ? '#573b78' : '#277985')
    polygon(r, [[x + 8, y + 6], [x + 12, y], [x + 16, y + 6], [x + 12, y + 4]], '#ebf9f8')
  }
  for (let i = 0; i < 12; i++) {
    const h = i === 3 || i === 8 ? 14 : 8 + rand(4)
    const x = i * 10
    r(x, 40 - h, 10, h, '#592d59')
    r(x, 41 - h, 9, h - 1, '#ad5952')
    r(x, 40 - h, 10, 3, '#479b56')
    r(x, 40 - h, 10, 1, '#d8ff81')
    for (let j = 0; j < 4; j++) r(x + rand(8), 44 - h + rand(h - 4), 2, 1, '#7a424f')
  }
  for (const [x, y] of [[7, 18], [46, 17], [92, 17]]) {
    r(x, y, 17, 4, '#633975')
    r(x, y, 17, 1, '#ffd5ff')
    r(x + 1, y + 1, 15, 2, '#f37385')
    for (let n = 0; n < 3; n++) {
      r(x + 2 + n * 5, y - 6, 3, 4, '#ea801f')
      r(x + 2 + n * 5, y - 6, 2, 3, '#fff174')
    }
  }
  // A tiny fox jumping between platforms.
  const fox = ['p...p....', 'ppppp..ww', 'pwpppw.pp', 'pwpwpw.pp', '.ppppppp.', '..wwww...', '.p...p...']
  fox.forEach((row, y) => Array.from(row).forEach((c, x) => {
    if (c !== '.') r(67 + x, 19 + y, 1, 1, c === 'w' ? '#fffbe1' : '#fb6233')
  }))
}
