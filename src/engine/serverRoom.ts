import { FLOOR, LEFT, LIFT, W } from './layout.ts'
import { type Paint, width } from './pixels.ts'
import { orb } from './outdoors.ts'

export interface OfficeService {
  name: string
  state: string
}

// Both renderers fill one row at a time across the eight cabinets.
export const rackCenters = [97, 148, 212, 263, 457, 508, 572, 623]
export const coolers = [51, 309, 411, 669]
export const rackRows = 4
export function serviceLight(state?: string) {
  switch (state) {
    case 'Alive': return '#58efa7'
    case 'Unreachable': return '#ff655e'
    case 'Stale': return '#ffca59'
    case 'Stopped': return '#a3b0cc'
    case 'Terminated': return '#ee70ad'
    case 'Unknown': return '#b9a0ec'
    default: return '#292e46'
  }
}

const ink = '#11152c'
const steel = '#506386'
const edge = '#93accc'
const ice = '#96edff'
const gold = '#ffda68'
const trayTop = 34
const spacing = 10

export function drawBasement(p: Paint, dark: boolean) {
  const { rect: r, box: b } = p
  const span = W - LEFT * 2
  b(LEFT, 0, span, FLOOR, dark ? '#1a2240' : '#2a395b', ink)
  // Raised floor panels and the clear aisle in front of the racks.
  r(LEFT + 1, 70, span - 2, 26, dark ? '#313f60' : '#495b7e')
  for (const y of [76, 85, 94]) {
    r(LEFT, y, span, 1, '#1d2845')
    for (let x = LEFT; x < W - LEFT; x += 32) {
      r(x, y - 8, 1, 8, '#232d4c')
      r(x + 3, y - 7, 2, 1, '#667796')
    }
  }
  for (const x of [LEFT, W - LEFT - 8]) {
    b(x, 0, 8, 82, steel, ink)
    r(x + 2, 2, 2, 74, edge)
  }
  for (const x of [32, 388]) {
    for (let i = 0; i < 3; i++) {
      const y = 15 + i * 4
      r(x, y, 300, 4, ink)
      r(x, y, 300, 2, [steel, '#3c93b3', '#b97154'][i])
      for (let k = x + 10; k < x + 300; k += 40) r(k, y, 4, 3, '#737a9f')
    }
    for (const offset of [0, 147, 295]) {
      b(x + offset, 13, 6, 59, steel, ink)
      r(x + offset + 1, 15, 1, 54, edge)
    }
  }
  for (const x of coolers) {
    b(x - 14, 27, 29, 49, '#39476d', ink)
    for (const y of [39, 62]) {
      orb(p, x, y, 11, ink)
      orb(p, x, y, 10, '#7784ab')
      orb(p, x, y, 9, '#172241')
      orb(p, x, y, 3, steel)
      r(x - 1, y - 1, 3, 3, ice)
    }
  }
  for (const x of rackCenters) {
    r(x - 25, 75, 50, 6, '#0d142b95')
    b(x - 23, 24, 46, 54, '#465779', ink)
    r(x - 22, 25, 44, 1, edge)
    r(x - 21, 27, 42, 5, '#202945')
    for (let i = -16; i <= 16; i += 4) r(x + i, 28, 2, 3, steel)
    for (let j = 0; j < rackRows; j++) {
      const y = trayTop + j * spacing
      b(x - 20, y, 40, 10, '#303d5a', ink)
      r(x - 18, y + 1, 36, 1, '#647ba1')
      for (let k = 0; k < 5; k++) r(x - 17 + k * 4, y + 3, 3, 5, ink)
      r(x + 5, y + 3, 12, 5, ink)
    }
    b(x - 21, 74, 42, 3, steel, ink)
  }

  // Sealed lift doors under the sign keep the middle of the floor readable.
  b(LIFT - 24, 10, 48, 70, steel, ink)
  b(LIFT - 19, 20, 38, 59, '#24304e', ink)
  for (const x of [LIFT - 17, LIFT + 1]) {
    b(x, 33, 16, 44, '#56698c', ink)
    r(x + 1, 34, 2, 41, edge)
    r(x + 4, 42, 8, 10, '#202949')
    r(x + 5, 43, 6, 2, '#86b7d2')
  }
  p.text(LIFT - 4, 23, 'B1', ice)
  for (const y of [80, 96]) {
    r(LEFT, y, span, 5, ink)
    for (let x = LEFT + 2; x < W - LEFT; x += 12) {
      r(x + 1, y + 1, 5, 1, gold)
      r(x, y + 2, 5, 1, gold)
      r(x - 1, y + 3, 5, 1, gold)
    }
  }
  b(LEFT, 0, span, 14, '#252b49', ink)
  for (let x = LEFT + 10; x < W - LEFT; x += 48) {
    r(x, 3, 28, 2, steel)
    r(x, 8, 28, 2, '#78c8e1')
  }
  const label = 'SERVER ROOM'
  const start = LIFT - Math.floor((width(label) + 13) / 2)
  b(start - 12, 0, width(label) + 37, 16, ink, ice)
  p.stamp(start, 4, ['xxxxxxxx', 'x.x....x', 'xxxxxxxx', '........', 'xxxxxxxx', 'x.x....x', 'xxxxxxxx'], { x: ice })
  p.text(start + 13, 4, label, ice)
}

export function basementMotion(p: Pick<Paint, 'rect'>, top: number, time: number, services?: readonly OfficeService[]) {
  for (let i = 0; i < rackCenters.length * rackRows; i++) {
    const y = top + trayTop + Math.floor(i / rackCenters.length) * spacing
    p.rect(rackCenters[i % rackCenters.length] + 6, y + 4, 10, 3, serviceLight(services?.[i]?.state))
  }
  for (const x of coolers) {
    for (const y of [top + 39, top + 62]) {
      const angle = (time / 420) * (x > LIFT ? -1 : 1)
      for (let i = 0; i < 5; i++) {
        const a = angle + i * 2 * Math.PI / 5
        for (let r = 4; r < 8; r++) {
          const t = a + r * 0.1
          p.rect(x + Math.round(Math.cos(t) * r) - 1, y + Math.round(Math.sin(t) * r) - 1, 3, 3, '#7294bb')
        }
      }
    }
  }
}
