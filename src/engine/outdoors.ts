import { tint, type Daylight } from './daylight.ts'
import { ROOM, W } from './layout.ts'
import { randomSequence, type Paint } from './pixels.ts'

const midnight = '#131329'
export function orb(p: Paint, x: number, y: number, radius: number, color: string) {
  for (let j = -radius; j <= radius; j++) {
    const w = Math.round(Math.sqrt(radius * radius - j * j))
    p.rect(x - w, y + j, 2 * w + 1, 1, color)
  }
}

export function spark(p: Paint, x: number, y: number, color: string) {
  p.rect(x - 1, y, 3, 1, color)
  p.rect(x, y - 2, 1, 5, color)
}

function skyline(p: Paint, dark: boolean, street: number, start: number, end: number) {
  const r = p.rect
  const rnd = randomSequence(78)
  for (let layer = 0; layer < 3; layer++) {
    const shade = dark ? ['#464682', '#303069', '#232345'][layer] : ['#c786a9', '#976694', '#604c82'][layer]
    const edge = dark ? ['#7158a4', '#56518d', '#484577'][layer] : ['#ffb18e', '#e58999', '#b6759f'][layer]
    for (let x = start - 5; x < end; ) {
      const w = 9 + rnd(18)
      const wing = x < 0 || x >= W
      const y = 11 + rnd(17) + layer * 10 + (wing ? rnd(52) + layer * 25 :
        Math.abs(x - 482) < 31 ? 21 : x > 115 && x < 330 ? 9 : 0)
      r(x, y, w, street - y, shade)
      r(x, y, 3, street - y, edge)
      if (rnd(3)) {
        r(x + 4, y - 4, w - 8, 4, shade)
        r(x + 5, y - 10, 1, 8, shade)
        r(x + 5, y - 11, 1, 2, '#ff7991')
      }
      for (let v = y + 3; v < (x > 27 && x < W - 27 ? 39 : street); v += 5) {
        for (let u = x + 5; u < x + w - 1; u += 4) {
          if (!rnd(3)) r(u, v, 2, 2, ['#ffbb77', '#60e5f8', '#c585ff', edge][rnd(4)])
        }
      }
      x += w + 1
    }
  }
}
export function outdoors(p: Paint, height: number, light: Daylight, start = 0, width = W) {
  const dark = light.night
  const { rect: r, box: b } = p
  const rnd = randomSequence(289)
  const bands = Array.from({ length: 6 }, (_, i) => tint(light.zenith, light.horizon, i / 5))
  // Seed each extension by its world position so adding a room on one side
  // leaves the sky over all existing rooms unchanged.
  const wings: number[] = []
  for (let x = start; x < 0; x += ROOM) wings.push(x)
  for (let x = W; x < start + width; x += ROOM) wings.push(x)
  r(start, 0, width, height, bands[5])
  bands.forEach((c, i) => r(start, i * 7, width, 7, c))
  p.ctx.save()
  p.ctx.globalAlpha = 1 - light.brightness
  for (let i = 0; i < 60; i++) r(rnd(W), rnd(29), 1, 1, '#ffe8d6')
  for (let i = 0; i < 10; i++) spark(p, rnd(W), rnd(23) + 3, '#fff6be')
  for (const x of wings) {
    const pick = randomSequence(4096 + x)
    for (let i = 0; i < 26; i++) r(x + pick(ROOM), pick(29), 1, 1, '#ffe8d6')
    for (let i = 0; i < 4; i++) spark(p, x + 1 + pick(ROOM - 2), pick(23) + 3, '#fff6be')
  }
  p.ctx.restore()
  const cx = 470 + Math.round(54 * light.arc)
  const cy = 22 - Math.round(7 * light.altitude)
  p.ctx.save()
  p.ctx.globalAlpha = Math.min(1, light.altitude * 6)
  orb(p, cx, cy, 15, dark ? '#7c71bc' : '#ffd195')
  orb(p, cx, cy, 12, dark ? '#b1a7e4' : '#ffdf97')
  orb(p, cx, cy, 10, dark ? '#e1eaff' : '#fff4b8')
  if (dark) {
    r(cx - 6, cy - 2, 3, 3, '#b8cafc')
    r(cx + 3, cy + 3, 4, 2, '#b8cafc')
  }
  p.ctx.restore()
  const clouds = [
    [2, 11],
    [108, 15],
    [266, 20],
    [399, 8],
    [339, 16],
  ]
  for (const x of wings) {
    const pick = randomSequence(7575 + x)
    clouds.push([x + 12 + pick(72), 7 + pick(10)], [x + 168 + pick(84), 10 + pick(12)])
  }
  for (const [x, y] of clouds) {
    r(x, y, 44, 1, bands[4])
    r(x + 11, y - 2, 24, 2, bands[3])
    r(x + 14, y - 3, 8, 1, bands[3])
  }
  const street = height - 28
  skyline(p, dark, street, start, start + width)
  // The street mirrors the lights of the skyline.
  r(start, street, width, 28, dark ? '#15182f' : '#584264')
  for (let i = 0; i < 160 * width / W; i++) {
    r(start + rnd(width), street + 1 + rnd(26), rnd(17) + 2, 1, ['#6460a6', '#9f6cb3', '#373568', '#505486'][rnd(4)])
  }
  for (let i = Math.floor(start / 43); i * 43 < start + width; i++) r(i * 43, street + 19, 26, 2, '#ffcf7c')
  b(22, street, W - 44, 11, '#41446d', midnight)
  r(23, street + 2, W - 46, 2, '#6a648b')
  for (let i = 0; i < 29; i++) {
    const x = 26 + i * 23
    r(x, street + 4, 1, 6, midnight)
    r(x + 4, street + 6, 15, 1, i % 3 === 0 ? '#56ffff' : '#23203e')
  }
  // Maintenance conduit, solar arrays, beacon mast.
  for (const x of [48, 80, 332, 364, 571, 603]) {
    b(x, 22, 30, 14, '#4d4974', midnight)
    r(x + 1, 23, 28, 1, '#a993c1')
    b(x + 3, 25, 17, 8, '#262543', midnight)
    for (let i = 0; i < 3; i++) r(x + 4, 26 + i * 2, 15, 1, '#8074a2')
    r(x + 22, 26, 4, 2, '#66fdea')
  }
  for (const x of [35, 676]) {
    r(x, 6, 2, 30, midnight)
    r(x - 4, 13, 10, 2, midnight)
    b(x - 4, 25, 10, 11, '#564d79', midnight)
    r(x, 5, 2, 3, '#ff627c')
    for (let i = 0; i < 41; i++)
      r(x === 35 ? x + i : x - i, 12 + Math.floor(0.8 * i - 0.014 * i * i), 1, 2, midnight)
  }
  p.ctx.save()
  p.ctx.translate(115, 0)
  // Retractable observatory dome.
  orb(p, 310, 36, 23, midnight)
  orb(p, 310, 36, 21, '#999adc')
  orb(p, 313, 38, 18, '#5e589d')
  r(305, 14, 6, 20, midnight)
  for (let i = 0; i < 16; i++) r(304 - i, 19 - i, 7, 7, midnight)
  for (let i = 0; i < 16; i++) r(305 - i, 20 - i, 5, 5, '#79cbec')
  p.ctx.restore()
  // Neon rooftop terminal.
  b(116, 15, 45, 19, '#38205e', midnight)
  b(118, 17, 41, 15, '#1e173c', '#fb5ac5')
  p.text(124, 21, 'OFFICE', '#ff98db')
  r(123, 29, 29, 1, '#cd459e')
  r(203, 26, 36, 8, midnight)
  r(205, 27, 32, 2, '#8176a3')
  b(22, 33, W - 44, 11, '#373558', midnight)
  r(23, 34, W - 46, 2, '#867fb6')
  r(23, 38, W - 46, 3, '#201c38')
  for (let i = 0; i < 28; i++) {
    const x = 26 + i * 24
    r(x, 34, 2, 8, midnight)
    r(x + 3, 39, 17, 1, i % 4 ? '#36edea' : '#f5aa65')
  }
}

export function skyMotion(p: Paint, time: number, start = 0, width = W) {
  const x = start + (Math.floor(time / 95) % (width + 60)) - 36
  const y = 7 + Math.round(Math.sin(time / 780) * 2)
  p.stamp(
    x,
    y,
    [
      '........#######....',
      '...#####bbwwbbb##..',
      '.##bbbbbbbbbbbbbb##',
      'r#yyywwwwwwwwwwwww#',
      '.##mmmmmmmmmmmm###.',
      '...###..######.....',
    ],
    { '#': midnight, r: '#ff305b', b: '#7668ad', w: '#66f7ff', m: '#41466c', y: '#ffc56f' },
  )
  for (const pole of [35, 676]) p.rect(pole, 5, 2, 2, Math.floor(time / 750) % 2 ? '#ff365d' : '#ffdcb6')
}
