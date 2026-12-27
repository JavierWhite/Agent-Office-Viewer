import { randomSequence, type Paint } from './pixels.ts'
import { orb, spark } from './outdoors.ts'

const black = '#131328'
const gold = '#ffce6b'
const aqua = '#54fff6'
const magenta = '#ff53c0'
const lavender = '#da9bff'

function rack(p: Paint, x: number, y: number, h: number) {
  const { rect: r, box: b } = p
  b(x, y, 19, h, '#54407a', black)
  for (let j = 0; j < Math.floor((h - 3) / 6); j++) {
    const v = y + 2 + 6 * j
    b(x + 2, v, 15, 6, '#25264c', black)
    r(x + 4, v + 2, 2, 2, j % 3 ? aqua : magenta)
    r(x + 8, v + 2, 6, 1, '#7064ad')
  }
}
export function cyberpunk(p: Paint, variation = 0) {
  const { rect: r, box: b } = p
  const rnd = randomSequence(75 + variation * 101)
  // Panoramic windows with a second skyline behind the terminals.
  r(32, 0, 416, 52, '#20173d')
  const sky = variation % 2
    ? ['#19285e', '#28377f', '#165d97', '#247fb2', '#26a7c0', '#6ae2da', '#e8ec91']
    : ['#342467', '#4d3485', '#6c41a3', '#a945b7', '#d851aa', '#ff719c', '#fa9d95']
  for (let i = 0; i < 7; i++) r(38, 5 + i * 6, 399, 6, sky[i])
  for (let x = 37; x < 438;) {
    const w = 6 + rnd(12)
    const y = 14 + rnd(25)
    r(x, y, w, 47 - y, '#33285c')
    r(x, y, 2, 47 - y, '#564495')
    if (rnd(2)) r(x + 3, y - 5, 1, 6, '#261e51')
    for (let j = y + 3; j < 46; j += 4)
      for (let k = 3; k < w - 2; k += 4) if (rnd(2)) r(x + k, j, 2, 2, [aqua, magenta, '#ffc19f'][rnd(3)])
    x += w + 1
  }
  for (const x of [108, 180, 252, 324, 396]) {
    b(x - 5, 0, 10, 52, '#3a3466', black)
    r(x + 2, 2, 1, 43, '#7664a0')
    r(x - 2, 5, 2, 37, '#0985af')
    r(x - 2, 8, 1, 28, aqua)
    for (let i = 0; i < 3; i++) r(x - 4, 26 + 4 * i, 6, 2, black)
  }
  for (let i = 0; i < 4; i++) {
    const x = 105 + 72 * i
    for (let j = 0; j <= 75; j++) r(x + j, Math.floor(Math.sin(j / 24) * 8), 1, 2, black)
    b(x + 12, 0, 55, 5, '#554287', black)
    r(x + 16, 2, 47, 2, i % 2 ? magenta : aqua)
    r(x + 17, 2, 45, 1, '#ffdeff')
  }
  for (const x of [173, 317]) {
    b(x, 10, 14, 26, '#aa247e', black)
    b(x + 1, 11, 12, 24, '#4f1a61', magenta)
    p.stamp(
      x + 3,
      14,
      [
        'xxx..xxx',
        '..x..x..',
        'xxxxxxxx',
        '..x..x..',
        'xxx..xxx',
        '..x..x..',
        '..xxxx..',
        '........',
        'xxxxxxxx',
        '...x....',
        'xxxxxxxx',
        'x..x...x',
        'x..x...x',
        'xxxxxxxx',
        '...x....',
        '...xxxxx',
      ],
      { x: '#ffaccf' },
    )
  }
  r(34, 45, 409, 7, '#302659')
  r(34, 48, 409, 1, '#a84fd5')
  for (const x of [101, 385]) rack(p, x, 25, 39)
  // A neon bolt on the central glass panel.
  b(240, 9, 25, 21, '#1f1241', aqua)
  p.stamp(
    247,
    12,
    [
      '......xxxx',
      '.....xxxx.',
      '....xxxx..',
      '...xxxx...',
      '..xxxx....',
      '.xxxxxxxxx',
      'xxxxxxxxx.',
      '....xxxx..',
      '...xxxx...',
      '...xxx....',
      '..xxx.....',
      '.xxx......',
      'xx........',
    ],
    { x: magenta },
  )
}

function eye(p: Paint, x: number, y: number) {
  p.stamp(
    x,
    y,
    [
      '........xx........',
      '.......xxxx.......',
      '......xx..xx......',
      '.....xx....xx.....',
      '....xxxxxxxxxx....',
      '...xxwwxxxxwwxx...',
      '..xxwwxxrrxxwwxx..',
      '.xxwwwxxrrxxwwwxx.',
      '..xxwwxxxxxxwwxx..',
      '...xxxwwwwwwxxx...',
      '.....xxxxxxxx.....',
      '........xx........',
      '.......xxxx.......',
      '........xx........',
    ],
    { x: gold, w: '#fff3c3', r: '#b62230' },
  )
}
function camera(p: Paint, x: number) {
  const { rect: r, box: b } = p
  r(x + 8, 1, 3, 9, black)
  b(x, 8, 17, 8, '#a69d97', black)
  r(x + 1, 9, 12, 2, '#e1d4ba')
  b(x - 3, 10, 5, 6, '#30273a', black)
  r(x - 2, 12, 2, 2, '#ff383e')
  r(x + 13, 13, 2, 1, '#ffab71')
}
export function ministry(p: Paint) {
  const { rect: r, box: b } = p
  r(33, 0, 412, 53, '#918986')
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 15; i++) {
      const x = 34 + 27 * i
      r(x, j * 10 + 1, 26, 9, '#aaa198')
      r(x + 1, j * 10 + 2, 2, 1, '#8c8285')
      r(x + 22, j * 10 + 7, 2, 1, '#8c8285')
    }
  for (const x of [144, 216, 288, 360]) {
    b(x - 27, 0, 54, 50, '#e27b56', '#514346')
    for (let j = 0; j < 8; j++)
      r(
        x - 25,
        1 + j * 5,
        50,
        5,
        ['#ac3b3d', '#c24a3e', '#db6146', '#ee834e', '#fc9e56', '#ffb96b', '#ffd887', '#ffe2a9'][j],
      )
    orb(p, x, 26, 12, '#ffdb8c')
    for (let j = 0; j < 7; j++) {
      const h = 6 + ((j * 5) % 13)
      r(x - 25 + j * 7, 46 - h, 7, h, '#69484a')
      r(x - 22 + j * 7, 42 - h, 1, 6, '#69484a')
    }
    for (const u of [x - 30, x + 23]) {
      b(u, 1, 10, 53, '#857975', '#473b3e')
      r(u + 1, 2, 3, 49, '#dbccb9')
      r(u + 5, 2, 1, 47, '#b6aba1')
      b(u - 1, 1, 12, 5, '#d7c5a8')
      b(u - 1, 43, 12, 7, '#746366')
    }
  }
  r(32, 48, 414, 5, '#493a41')
  r(32, 48, 414, 1, gold)
  // Severe concrete, crimson standards and a fictional all-seeing seal.
  for (const x of [108, 180, 252, 324, 396]) {
    b(x - 13, 1, 26, 37, '#821d2e', black)
    r(x - 10, 2, 20, 35, '#c22b32')
    for (let j = 0; j < 12; j++) r(x - 12 + j, 37 + j, 25 - 2 * j, 1, j < 6 ? '#9a2231' : '#6c1d30')
    for (const u of [x - 10, x + 9]) r(u, 4, 1, 31, '#ffb54b')
    r(x - 14, 1, 29, 2, '#e6b463')
    eye(p, x - 9, 11)
    r(x - 6, 29, 12, 1, gold)
    r(x - 4, 32, 8, 1, gold)
  }
  for (const x of [97, 385]) {
    b(x, 45, 28, 19, '#594344')
    b(x - 2, 43, 32, 4, '#b4a396')
    for (let j = 0; j < 2; j++) b(x + 2, 48 + j * 7, 24, 7, '#877678')
    r(x + 11, 50, 6, 1, gold)
    r(x + 11, 57, 6, 1, gold)
    b(x + 8, 32, 11, 11, '#241f2c')
    for (let j = 0; j < 3; j++) r(x + 10, 34 + j * 2, 7, 1, '#746c68')
  }
  camera(p, 102)
  camera(p, 385)
}

export function vine(p: Paint, x: number, y: number, h: number, seed: number) {
  const rnd = randomSequence(seed)
  for (let i = 0; i < h; i++) {
    const u = x + Math.round(Math.sin(i * 0.32) * 2)
    p.rect(u, y + i, 2, 2, '#214737')
    if (i % 3 === 0) {
      const dx = i % 2 ? -3 : 1
      p.rect(u + dx, y + i, 4, 3, '#254b41')
      p.rect(u + dx, y + i, 3, 2, rnd(2) ? '#7fbe56' : '#4c9959')
      if (rnd(5) === 0) p.rect(u + dx, y + i, 2, 2, '#ff9fda')
    }
  }
}

export function crystal(p: Paint, x: number, y: number, color: string) {
  p.stamp(
    x,
    y,
    [
      '....w....',
      '...wwc...',
      '..wwccs..',
      '.wwcccss.',
      'wwwcccsss',
      'wwccccsss',
      '.wcccsss.',
      '..cccss..',
      '...ccs...',
      '....s....',
    ],
    { w: '#fffbef', c: color, s: '#8057d6' },
  )
}

function candle(p: Paint, x: number, y: number) {
  p.box(x, y, 5, 9, '#f5bc6c')
  p.rect(x + 1, y + 1, 1, 6, '#fff6d0')
  p.rect(x + 1, y - 4, 3, 5, '#f76b34')
  p.rect(x + 2, y - 6, 1, 6, '#ffe47c')
}

export function fantasy(p: Paint) {
  const { rect: r, box: b } = p
  r(31, 0, 416, 54, '#422d50')
  for (let j = 0; j < 6; j++)
    for (let i = 0; i < 23; i++) {
      const x = 35 + 18 * i + (j % 2) * 8
      r(x, 9 * j, 17, 8, (j + i) % 2 ? '#765273' : '#604769')
      r(x, 9 * j, 16, 1, '#9b6e86')
    }
  for (const x of [144, 216, 288, 360]) {
    orb(p, x, 26, 25, '#3d294a')
    orb(p, x, 26, 23, '#d09c64')
    orb(p, x, 26, 21, '#412e6a')
    orb(p, x, 26, 19, '#ad85ee')
    r(x - 21, 26, 43, 24, '#392658')
    r(x - 19, 26, 39, 21, '#b89bff')
    r(x - 19, 31, 39, 15, '#ffa4c9')
    for (let i = 0; i < 8; i++) {
      const l = x - 17 + 5 * i
      const h = 3 + ((i * 5 + x) % 11)
      r(l, 48 - h, 3, h, '#503b83')
      for (let j = 0; j < 6; j++) r(l - 4 + j, 46 - h + j, 11 - 2 * j, 1, '#2e6965')
    }
    for (const u of [x - 25, x + 21]) {
      r(u, 25, 5, 26, '#ab714a')
      r(u + 1, 25, 1, 26, gold)
    }
    spark(p, x - 14, 24, '#fffaa5')
  }
  for (const x of [108, 180, 252, 324, 396]) {
    b(x - 6, 0, 13, 53, '#674062')
    r(x - 4, 0, 3, 49, '#a8787c')
    r(x + 3, 0, 2, 49, '#452b4b')
    for (const v of [1, 43]) b(x - 8, v, 17, 5, '#c68357')
    r(x, 0, 1, 15, '#f8cb7c')
    orb(p, x, 21, 9, '#78446b')
    orb(p, x, 21, 7, '#b47887')
    crystal(p, x - 4, 16, x % 2 ? aqua : lavender)
    vine(p, x - 9, 1, 31, 7 + x)
  }
  for (let i = 0; i < 29; i++) vine(p, 37 + i * 14, 0, 5 + ((i * 7) % 13), i + 7)
  // Magical library and clustered mushrooms.
  for (const x of [95, 390]) {
    b(x, 32, 28, 30, '#422537')
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < 5; i++) {
        const h = 7 + ((i + j * 2) % 5)
        const u = x + 2 + i * 5,
          v = 44 + j * 13
        b(u, v - h, 5, h + 1, ['#e66556', '#53966a', '#9668bd', '#376994', '#ad554f'][i])
        r(u + 1, v - 3, 3, 1, gold)
      }
      b(x - 1, 45 + j * 13, 30, 4, '#b06e48')
    }
    candle(p, x + 3, 23)
    candle(p, x + 10, 25)
    for (let j = 0; j < 2; j++) {
      const u = x + 21 - 8 * j,
        v = 59 + j * 4
      b(u - 2, v, 5, 9, '#ffdfa4')
      orb(p, u, v, 5, '#a44163')
      r(u - 6, v, 13, 3, '#ff796a')
      r(u - 2, v - 3, 2, 2, '#ffefa7')
    }
  }
}

function canister(p: Paint, x: number, y: number, color: string) {
  const { box: b, rect: r } = p
  b(x, y, 21, 34, '#114044', black)
  r(x + 2, y + 5, 17, 24, '#208b73')
  r(x + 3, y + 8, 15, 19, '#41d195')
  r(x + 4, y + 7, 2, 18, '#b6ffbe')
  orb(p, x + 11, y + 22, 6, '#26806d')
  orb(p, x + 11, y + 21, 5, color)
  r(x + 9, y + 19, 1, 3, black)
  r(x + 13, y + 19, 1, 3, black)
  for (const j of [0, 28]) {
    b(x - 1, y + j, 23, 6, '#719c96')
    r(x, y + j + 1, 21, 1, '#d9f6ce')
    r(x + 10, y + j + 3, 5, 1, color)
  }
}

export function greenhouse(p: Paint) {
  const { rect: r, box: b } = p
  const rnd = randomSequence(897)
  r(33, 0, 412, 52, '#185a52')
  for (let i = 0; i < 14; i++) {
    const x = 36 + i * 29
    b(x, 3, 29, 46, '#65ce9e', '#102e34')
    r(x + 2, 5, 25, 16, '#b4efbd')
    for (let j = 0; j < 7; j++) {
      const v = rnd(23) + 21
      r(x + j * 4 + 2, v, 2, 48 - v, '#267662')
      for (let k = 0; k < 4; k++) r(x + j * 4 + 1, v + k * 5, 4, 3, '#399366')
    }
    r(x + 3, 5, 1, 40, '#cdffe0')
  }
  for (const x of [108, 180, 252, 324, 396]) {
    b(x - 9, 1, 18, 52, '#4c7774')
    for (let j = 0; j < 6; j++) r(x - 7, 7 + j * 6, 14, 2, '#2b4d57')
    vine(p, x + 8, 2, 27, x)
    vine(p, x - 10, 1, 30, x + 6)
  }
  for (let i = 0; i < 18; i++) vine(p, 42 + 22 * i, 1, 5 + rnd(10), i + 9)
  for (const x of [180, 252, 324]) {
    b(x - 10, 12, 21, 20, '#263e42')
    b(x - 9, 13, 19, 18, '#184536', '#8fffc9')
    p.stamp(
      x - 5,
      17,
      [
        '...xxxxx...',
        '.....x.....',
        '.....x.....',
        '....x.x....',
        '...x...x...',
        '..x...x.x..',
        '.xxxxxxxxx.',
        'xxxxxxxxxxx',
        'xxxxxxxxxxx',
      ],
      { x: '#bcff68' },
    )
  }
  r(34, 48, 412, 3, '#285258')
  for (let i = 0; i < 55; i++) for (let j = 0; j < 3; j++) r(34 + i * 7 + j, 48 + j, 3, 1, '#fdd458')
  for (const x of [102, 386]) canister(p, x, 30, x === 102 ? '#ffae63' : '#c1ff58')
}

function planet(p: Paint, x: number, y: number, c: string) {
  orb(p, x, y, 11, '#2e214e')
  orb(p, x, y, 10, c)
  orb(p, x + 3, y + 2, 8, '#a050ae')
  for (let i = -16; i <= 16; i++) p.rect(x + i, y + 2 - Math.floor(i / 3), 1, 2, gold)
  p.rect(x - 6, y - 4, 4, 2, '#ffedd7')
}
export function observatory(p: Paint) {
  const { rect: r, box: b } = p
  const rnd = randomSequence(816)
  r(32, 0, 415, 53, '#211747')
  for (let i = 0; i < 409; i++) {
    const y = 25 + Math.round(Math.sin(i * 0.045) * 12)
    r(35 + i, y - 9, 1, 20, '#432978')
    r(35 + i, y - 4, 1, 11, '#583993')
    r(35 + i, y + rnd(7), 1, 2, '#7953b7')
  }
  for (let i = 0; i < 120; i++) r(36 + rnd(406), rnd(48), 1, 1, '#fff9cc')
  for (let i = 0; i < 16; i++) spark(p, 45 + rnd(390), rnd(37) + 6, '#ffd0f6')
  for (const x of [108, 180, 252, 324, 396]) {
    for (let j = 0; j < 20; j++) {
      const v = Math.floor((j * j) / 24)
      for (const dx of [-1, 1]) {
        r(x + dx * (19 - j), v, 4, 7, '#9d6783')
        r(x + dx * (19 - j), v, 3, 2, gold)
      }
    }
    b(x - 3, 17, 9, 36, '#825581', black)
    r(x - 2, 18, 1, 33, gold)
  }
  for (const x of [180, 252, 324]) planet(p, x, 22, x === 252 ? '#f898c2' : '#78e7ff')
  for (const x of [110, 388]) {
    for (let j = 0; j < 22; j++) {
      r(x - 1 - Math.floor(j / 2), 43 + j, 3, 1, gold)
      r(x + 1 + Math.floor(j / 2), 43 + j, 3, 1, gold)
      r(x - 10 + j, 43 - Math.floor(j * 0.65), 6, 9, black)
    }
    for (let j = 0; j < 22; j++) {
      r(x - 9 + j, 44 - Math.floor(j * 0.65), 4, 6, j % 8 < 2 ? '#995440' : '#f4ac5a')
      r(x - 9 + j, 44 - Math.floor(j * 0.65), 2, 1, '#ffdd9c')
    }
    b(x + 10, 27, 8, 13, '#ffd577')
    r(x + 15, 28, 2, 10, '#8fffe6')
    orb(p, x + 1, 45, 4, '#4c356c')
    orb(p, x + 1, 45, 2, gold)
  }
}
