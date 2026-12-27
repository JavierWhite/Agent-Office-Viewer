import { randomSequence, type Paint } from './pixels.ts'
import { orb } from './outdoors.ts'
import { vine } from './interiors.ts'
import { ROOM } from './layout.ts'
const ink = '#251b33'
const gold = '#ffd981'

function palm(p: Paint, x: number, y: number) {
  const { rect: r, box: b } = p
  r(x - 12, y - 2, 24, 4, '#261a3355')
  r(x - 1, y - 33, 3, 24, '#305346')
  for (const [dir, h] of [
    [1, 20],
    [-1, 25],
    [1, 31],
    [-1, 36],
    [1, 39],
  ]) {
    for (let j = 0; j < 11; j++) {
      const w = j < 5 ? j : 10 - j
      r(x + dir * j, y - h - Math.round(Math.sin(j / 4) * 5), 2, w + 2, dir === 1 ? '#1c755b' : '#319062')
      r(x + dir * j, y - h - Math.round(Math.sin(j / 4) * 5), 2, 1, '#b1e362')
    }
  }
  b(x - 8, y - 12, 16, 12, '#d9764b', ink)
  b(x - 10, y - 15, 20, 5, '#ffe197', ink)
  r(x - 6, y - 9, 2, 7, '#ffa65c')
  r(x + 3, y - 9, 3, 8, '#a54137')
}

export function cafe(p: Paint) {
  const { rect: r, box: b, stamp } = p
  const rnd = randomSequence(54)
  r(0, 0, ROOM, 66, '#874044')
  for (let i = 0; i < 35; i++) {
    r(9 * i, 1, 7, 65, '#b25a46')
    r(9 * i, 3, 1, 56, '#da7353')
  }
  // Backlit menu and a chrome espresso machine
  b(16, 5, 60, 24, '#422632', ink)
  b(18, 7, 56, 20, '#344040', gold)
  p.text(25, 10, 'COFFEE', gold)
  for (let j = 0; j < 2; j++) {
    r(26, 20 + j * 3, 18 + j * 6, 1, '#c1dfb5')
    r(54, 20 + j * 3, 10, 1, '#fff4d4')
  }
  stamp(
    60,
    10,
    ['...y.y...', '..y.y....', '.........', 'wwwwwwww.', 'wwwwww..w', 'wwwwwwww.', '.wwww....', 'wwwwwwww.'],
    { w: '#fff8df', y: gold },
  )
  b(14, 48, 74, 26, '#723844')
  for (let i = 0; i < 3; i++) {
    b(17 + i * 23, 53, 21, 19, '#a55240')
    r(23 + i * 23, 56, 8, 2, gold)
  }
  b(11, 46, 81, 6, '#ea9562')
  r(12, 47, 79, 2, '#ffcc79')
  b(25, 30, 31, 17, '#9c99a5', ink)
  b(26, 31, 29, 5, '#e2c8b9')
  r(28, 36, 23, 9, ink)
  for (let j = 0; j < 2; j++) {
    r(32 + j * 11, 36, 3, 3, '#a794a0')
    r(31 + j * 11, 40, 6, 5, '#ffecce')
    r(31 + j * 11, 40, 6, 1, '#774037')
    r(29 + j * 5, 32, 3, 2, j ? '#cf4739' : '#6abd65')
  }
  for (let i = 0; i < 3; i++) {
    b(60 + i * 8, 36 + rnd(3), 7, 10, ['#e9c672', '#f38765', '#a2c8c7'][i])
    r(62 + i * 8, 34, 3, 4, '#48333b')
  }
  // Cushioned banquette below the warm windows.
  for (const x of [96, 159, 222]) {
    b(x, 3, 61, 44, '#784553', ink)
    b(x + 3, 6, 55, 38, '#ea8468', gold)
    r(x + 4, 8, 53, 7, '#bc5d7b')
    r(x + 4, 23, 53, 20, '#ffbe7a')
    for (let j = 0; j < 9; j++) {
      const h = rnd(12) + 4
      r(x + 4 + j * 6, 43 - h, 6, h, '#a14c63')
      r(x + 5 + j * 6, 44 - h, 2, 2, gold)
    }
    r(x + 28, 6, 4, 37, '#63313d')
    r(x + 3, 19, 55, 2, '#63313d')
    r(x + 30, 0, 1, 9, ink)
    orb(p, x + 30, 13, 6, '#ffb64a')
    r(x + 21, 13, 19, 3, ink)
    r(x + 22, 14, 17, 2, '#ffd274')
    r(x + 25, 16, 11, 2, '#fffacd')
    vine(p, x, 0, 20, x)
  }
  b(96, 48, 184, 19, '#89394a')
  for (let x = 98; x < 276; x += 30) {
    b(x, 47, 30, 15, '#c95348')
    r(x + 2, 48, 26, 2, '#ff9970')
    r(x + 14, 54, 2, 2, '#8f3c45')
    b(x, 60, 30, 8, '#e26a4f')
  }
  b(95, 67, 187, 5, '#622c39')
  palm(p, 294, 77)
}

export function executive(p: Paint) {
  const { rect: r, box: b } = p
  const rnd = randomSequence(99)
  r(0, 0, ROOM, 66, '#413050')
  // Wraparound windows and the skyline
  for (let j = 0; j < 6; j++)
    r(75, 1 + j * 10, 227, 10, ['#2b316d', '#435397', '#607cba', '#7bbaca', '#f7b598', '#d4868d'][j])
  for (let x = 78; x < 293; x += 9) {
    const h = rnd(25) + 6
    r(x, 60 - h, 9, h, '#333660')
    r(x, 59 - h, 7, 2, '#58568b')
    for (let j = 0; j < h - 2; j += 4) {
      r(x + 1 + rnd(2) * 3, 62 - h + j, 2, 1, rnd(2) ? gold : '#7bcced')
    }
  }
  for (let x = 75; x < 302; x += 37) {
    r(x, 0, 5, 62, ink)
    r(x + 1, 0, 1, 60, '#ad8664')
    for (let j = 0; j < 22; j++) r(x + 6 + j, 27 - j, 5, 1, '#a3dffc36')
  }
  r(75, 59, 225, 4, ink)
  r(75, 60, 225, 1, gold)
  // A mahogany library with brass trim
  b(10, 2, 61, 66, '#79424a', ink)
  for (let y = 6; y < 57; y += 17) {
    r(14, y, 53, 15, ink)
    for (let x = 15; x < 64; x += 5) {
      const h = 7 + rnd(7)
      r(x, y + 15 - h, 4, h, ['#b95445', '#458397', '#a97683', '#c69857'][rnd(4)])
      r(x, y + 17 - h, 4, 1, gold)
    }
    r(14, y + 15, 53, 1, '#d78351')
  }
  b(13, 57, 55, 10, '#632e3c')
  r(37, 60, 6, 1, gold)
  // Global operations screen with gold frame
  b(85, 8, 73, 40, '#5e4360', ink)
  b(87, 10, 69, 36, '#1a294c', gold)
  for (let i = 0; i < 9; i++) r(90 + i * 8, 11, 1, 34, '#283a5e')
  for (let j = 0; j < 4; j++) r(88, 15 + j * 8, 67, 1, '#283a5e')
  for (const [x, y, w, h] of [
    [104, 20, 10, 5],
    [110, 32, 4, 8],
    [135, 20, 14, 5],
    [126, 29, 6, 6],
    [143, 36, 5, 3],
  ]) {
    for (let j = -h; j <= h; j += 2) {
      const k = Math.round((1 - (j * j) / (h * h)) * w)
      r(x - k + rnd(4), y + j, 2 * k + rnd(3), 2, '#479fa0')
    }
    r(x, y, 3, 3, gold)
  }
  b(89, 57, 64, 12, '#76424c')
  r(89, 57, 64, 2, gold)
  for (let x = 94; x < 151; x += 19) {
    b(x, 52, 14, 6, '#994a3d')
    r(x + 5, 45, 4, 8, gold)
    orb(p, x + 7, 46, 5, gold)
    r(x + 4, 44, 3, 2, '#fff8de')
  }
  for (const x of [73, 279]) palm(p, x, 77)
  r(145, 69, 117, 19, '#653044')
  b(148, 70, 111, 16, '#843b44', gold)
}
