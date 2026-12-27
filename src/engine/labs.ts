import type { Paint } from './pixels.ts'
import { orb, spark } from './outdoors.ts'
import { gameLevel, networkMap } from './wallArt.ts'
import type { RoomTheme } from './roomThemes.ts'

const ink = '#10192c'
const cyan = '#74f7ff'
const amber = '#ffb65b'
const steel = '#345174'
const white = '#eeffff'
const gold = '#ffe964'
const pink = '#ff62b2'

function beam(p: Paint, x: number, y: number, u: number, v: number, width: number, color: string) {
  const n = Math.max(Math.abs(x - u), Math.abs(y - v))
  for (let i = 0; i <= n; i++)
    p.rect(Math.round(x + (u - x) * i / n) - width, Math.round(y + (v - y) * i / n) - width, width * 2 + 1, width * 2 + 1, color)
}

export function command(p: Paint, variant = 0) {
  const { rect: r, box: b } = p
  r(0, 0, 312, 53, ink)
  const signal = variant % 2 ? amber : cyan
  for (const x of [31, 218]) {
    const data = x === 31 ? x + 4 : x + 40
    b(x, 2, 63, 46, '#132e47', steel)
    r(x + 3, 4, 57, 1, signal)
    for (let i = 0; i < 10; i++) {
      const h = 2 + (i * 7 + variant * 3 + x) % 11
      r(data + i * 2, 24 - h, 1, h, i % 4 ? '#4a9ebe' : signal)
      r(data + i * 2, 29 + i % 3 * 3, 2, 1, cyan)
    }
    for (let j = 0; j < 3; j++) r(data, 36 + 3 * j, 9 + (variant + j * 7) % 14, 1, steel)
    const cx = x === 31 ? 77 : 235
    for (const radius of [14, 10, 6]) {
      orb(p, cx, 22, radius, '#287788')
      orb(p, cx, 22, radius - 1, '#062439')
    }
    r(cx - 14, 22, 29, 1, '#268597')
    r(cx, 8, 1, 29, '#268597')
    for (const [dx, dy] of [[4, -6], [-8, 3], [8, 5]]) r(cx + dx, 22 + dy, 2, 2, dx < 0 ? amber : cyan)
    for (let i = 0; i < 7; i++) r(cx - 14 + i * 4, 40, 3, 2, i === variant % 7 ? amber : '#358194')
  }
  for (const x of [9, 281]) {
    b(x, 0, 22, 51, '#243654', ink)
    for (let j = 0; j < 6; j++) {
      const y = 3 + j * 8
      b(x + 2, y, 18, 7, ink, '#416282')
      r(x + 5, y + 2, 7, 1, '#486f87')
      r(x + 14, y + 2, 3, 2, (variant + j) % 3 ? cyan : amber)
    }
  }
  b(94, 2, 124, 45, '#477394', ink)
  networkMap((x, y, w, h, c) => r(x + 96, y + 4, w, h, c), variant)
  r(99, 1, 114, 1, cyan)
  for (const x of [12, 76, 131, 186, 242]) {
    b(x, 46, 54, 8, '#243854', ink)
    r(x + 2, 47, 50, 1, '#7892a5')
    for (let i = 0; i < 8; i++) r(x + 4 + i * 6, 50, 4, 1, i % 3 ? '#1599aa' : signal)
  }
}

export function robotics(p: Paint, variant = 0) {
  const { rect: r, box: b } = p
  const orange = variant % 2 ? '#f0584a' : '#ff9029'
  for (let i = 0; i < 13; i++) {
    const x = i * 24
    b(x, 0, 25, 53, '#a3c6ce', '#658698')
    r(x + 2, 3, 2, 46, '#daebdd')
    r(x + 4, 41, 19, 1, '#6c94a1')
  }
  b(0, 1, 312, 6, '#40546c', ink)
  for (const x of [21, 122, 223]) r(x, 3, 68, 2, white)
  for (const x of [16, 106, 216]) {
    b(x, 9, x === 106 ? 100 : 80, 32, '#2c4f6a', ink)
    for (let y = 12; y < 40; y += 6) r(x + 2, y, x === 106 ? 96 : 76, 1, '#416580')
    for (let j = 0; j < 6; j++) r(x + 4, 13 + 4 * j, 5 + (j * 7 + variant) % 13, 1, j % 3 ? '#689bb2' : cyan)
  }
  for (const s of [-1, 1]) {
    const foot = 156 + 106 * s, elbow = 156 + 87 * s, wrist = 156 + 61 * s
    b(foot - 13, 39, 26, 7, steel, ink)
    for (const [w, c] of [[4, ink], [3, orange], [1, '#ffce71']] as const) {
      beam(p, foot, 37, elbow, 12, w, c)
      beam(p, elbow, 12, wrist, 23, w, c)
    }
    for (const [x, y] of [[foot, 37], [elbow, 12], [wrist, 23]]) {
      orb(p, x, y, 6, ink)
      orb(p, x, y, 4, '#627a94')
      orb(p, x, y, 2, white)
    }
    b(wrist - 3, 26, 7, 5, orange, ink)
    for (const d of [-1, 1]) {
      beam(p, wrist + 2 * d, 31, wrist + 5 * d, 34, 1, ink)
      r(wrist + 5 * d - 1, 34, 3, 4, ink)
    }
  }
  // A prototype inspection drone in the middle of the calibration bay.
  for (const s of [-1, 1]) {
    r(154 + s * 14, 23, 4, 3, white)
    r(145 + s * 18, 19, 22, 2, cyan)
    b(152 + s * 18, 21, 8, 6, orange, ink)
    beam(p, 156 + s * 5, 29, 156 + s * 8, 34, 1, ink)
  }
  b(145, 16, 22, 15, white, ink)
  b(147, 19, 18, 9, '#193c53', ink)
  for (const x of [150, 159]) r(x, 21, 3, 4, cyan)
  r(0, 45, 312, 8, '#3e5361')
  for (let x = 0; x < 309; x += 9) for (let j = 0; j < 4; j++) r(x + j, 46 + j, 4, 1, '#ffbd36')
}

export function games(p: Paint, variant = 0) {
  const { rect: r, box: b } = p
  r(0, 0, 312, 54, '#29173f')
  for (let i = 0; i < 19; i++) {
    r(12 + i * 16, 0, 8, 51, '#412558')
    if (i % 2) spark(p, 14 + i * 16, 4 + (i * 7) % 16, gold)
  }
  b(91, 0, 130, 49, '#583882', ink)
  b(93, 2, 126, 45, ink, pink)
  gameLevel((x, y, w, h, c) => r(x + 96, y + 4, w, h, c), variant)
  for (const s of [-1, 1]) {
    const x = 156 + 127 * s
    const c = s > 0 ? cyan : pink
    b(x - 16, 3, 32, 51, '#5647a1', ink)
    b(x - 15, 4, 30, 8, c, ink)
    b(x - 13, 13, 26, 22, '#181531', ink)
    for (let n = 0; n < 3; n++) r(x - 9 + n * 7, 28 - n * 3, 6, 2, c)
    spark(p, x - 7, 20, gold)
    b(x - 17, 35, 34, 6, '#874695', ink)
    r(x - 8, 32, 2, 5, white)
    orb(p, x - 7, 32, 2, '#ff4169')
    r(x + 5, 36, 5, 2, gold)
    // Oversized wall-mounted gamepads.
    const pad = 156 + 75 * s
    for (const d of [-1, 1]) {
      orb(p, pad + 8 * d, 26, 8, ink)
      orb(p, pad + 8 * d, 26, 6, '#ebe5ff')
      b(pad + 8 * d - 4, 26, 9, 11, '#a399eb', ink)
    }
    r(pad - 13, 21, 27, 10, '#ebe5ff')
    r(pad - 11, 24, 9, 3, ink)
    r(pad - 8, 21, 3, 9, ink)
    orb(p, pad + 6, 27, 2, '#ef3e72')
    orb(p, pad + 10, 23, 2, '#584bc2')
    for (const j of [-1, 0, 1]) {
      const u = pad + j * 9
      for (let i = -4; i <= 4; i++) r(u - 4 + Math.abs(i), 10 + i, 9 - 2 * Math.abs(i), 1, i < 0 ? gold : '#ff9d45')
    }
  }
  r(0, 49, 312, 4, '#654799')
  r(0, 50, 312, 1, pink)
}

export function labMotion(p: Paint, x: number, y: number, theme: RoomTheme, time: number) {
  const { kind, variation } = theme
  const t = time / 1000 + variation
  if (kind === 'command') {
    for (const u of [77, 235]) {
      const a = t * 1.5 + u
      beam(p, x + u, y + 22, x + u + Math.round(Math.cos(a) * 13), y + 22 + Math.round(Math.sin(a) * 13), 0, cyan)
    }
    const scan = x + 97 + Math.floor((t * 19) % 118)
    p.rect(scan, y + 4, 1, 40, '#87fafa58')
  } else if (kind === 'robotics') {
    const v = y + 36 + Math.round(Math.sin(t * 2) * 2)
    p.rect(x + 144, v, 24, 1, cyan)
    p.rect(x + 150, v + 2, 12, 1, white)
  } else if (kind === 'game') {
    for (const u of [81, 231]) spark(p, x + u + Math.round(Math.sin(t * 2) * 9), y + 7, white)
  }
}
