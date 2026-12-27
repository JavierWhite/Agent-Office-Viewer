import { painter } from './pixels'
import { daylight, tint } from './daylight'

// A tiny second view of the same illustrated sky. Redraw only as the minute changes.
export function drawClockScene(ctx: CanvasRenderingContext2D, minute: number) {
  const { zenith, horizon, sky, key, night, altitude, arc } = daylight(minute)
  const { rect, stamp } = painter(ctx)
  for (let y = 0; y < 40; y++) rect(0, y, 84, 1, tint(zenith, horizon, y / 40))
  if (night) {
    for (let i = 1; i <= 27; i++) rect(i * 17 % 83, i * i % 27, 1, 1, i % 3 ? sky : horizon)
  }
  const x = Math.round(12 + 59 * arc)
  const y = Math.round(18 - 13 * altitude)
  stamp(x, y, ['...xxx...', '.xxxxxxx.', '.xxxxxxx.', 'xxxxxxxxx', 'xxxxxxxxx',
    'xxxxxxxxx', '.xxxxxxx.', '.xxxxxxx.', '...xxx...'], { x: night ? sky : key })
  const ink = '#16172b'
  for (let i = 0; i < 14; i++) {
    const top = 24 + (i * 17) % 10
    rect(i * 6, top, 6, 18, tint(horizon, '#393268', .45))
  }
  for (let i = 0; i < 10; i++) {
    const left = i * 9 - 3
    const top = [24, 30, 22, 29, 34, 35, 31, 25, 20, 27][i]
    const wall = i % 2 ? '#343057' : '#262445'
    if (i % 3 === 2) {
      rect(left + 3, top - 3, 4, 3, wall)
      rect(left + 5, top - 8, 1, 6, wall)
      rect(left + 5, top - 8, 1, 1, '#ff9678')
    }
    rect(left, top, 9, 40 - top, wall)
    for (let row = top + 2; row < 39; row += 3) for (let col = left + 1; col < left + 8; col += 3) {
      rect(col, row, 2, 1, (col + row * 2) % 7 < 2 ? '#ffd587' : '#565685')
    }
  }
  rect(0, 39, 84, 1, '#736889')
  rect(0, 40, 84, 6, ink)
  const cat = ['..x.....x..','..xx...xx..','..xxxxxxx..','.xxxxxxxxx.',
    '.xxxxxxxxx.','..xxxxxxx..','...xxxxx...','...xxxxx...','..xxxxxxx..',
    '..xxxxxxx..','.xxxxxxxxx.','.xxxxxxxxx.','xxxxxxxxxxx']
  stamp(31, 27, cat, { x: ink })
  stamp(43, 28, cat, { x: '#ea934e' })
  rect(32, 33, 8, 1, '#d25a57')
  rect(45, 34, 7, 1, '#844865')
  stamp(24, 36, ['xx......xx','.x.....xxx','.xxxxxxxxx','..xxxxxxxx'], { x: ink })
  stamp(52, 38, ['xx.....xx','xxxxxxxx.','xxxxxxx..'], { x: '#ea934e' })
}
