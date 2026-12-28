import { aperture, glazing } from './sunlight.ts'
import { roomTheme, type RoomTheme } from './roomThemes.ts'
import { command, games, robotics, labMotion } from './labs.ts'
import type { Daylight } from './daylight.ts'
import type { Department } from '../types/agent.ts'
import { cafe, executive } from './suite.ts'
import { type Building, floorColumns, LEFT, RIGHT, TOP, LIFT, ROOM, FLOOR, seatX, floorTop } from './layout.ts'
import { randomSequence, width, type Paint } from './pixels.ts'
import { outdoors, spark, skyMotion } from './outdoors.ts'
import { drawBasement } from './serverRoom.ts'
import {
  cyberpunk,
  ministry,
  fantasy,
  greenhouse,
  observatory,
  vine,
} from './interiors.ts'

const outline = '#161529'
const palettes = {
  Dev: {
    accent: '#51ffff',
    body: '#444079',
    light: '#8b80cd',
    floor: '#413969',
    joint: '#2f2c58',
    draw: cyberpunk,
  },
  Management: {
    accent: '#ffce70',
    body: '#643c3b',
    light: '#c78e65',
    floor: '#897976',
    joint: '#5e5055',
    draw: ministry,
  },
  Art: {
    accent: '#ffd98b',
    body: '#995453',
    light: '#ec9a61',
    floor: '#97566b',
    joint: '#72415c',
    draw: fantasy,
  },
  QA: {
    accent: '#b7ff5d',
    body: '#41676a',
    light: '#9ed7ac',
    floor: '#567d7b',
    joint: '#386665',
    draw: greenhouse,
  },
  'Security Reviewer': {
    accent: '#67fff0',
    body: '#1e354a',
    light: '#58869e',
    floor: '#203448',
    joint: '#122033',
    draw: command,
  },
  Research: {
    accent: '#ffb3fa',
    body: '#574d89',
    light: '#b396dd',
    floor: '#524477',
    joint: '#3c345e',
    draw: observatory,
  },
}

const labPalettes = {
  robotics: {
    body: '#35526b', light: '#d9eced', accent: '#ffb343', floor: '#799aa9', joint: '#45647b', draw: robotics,
  },
  game: {
    body: '#5a3889', light: '#c298f7', accent: '#ff99cc', floor: '#483269', joint: '#2f1e4a', draw: games,
  },
}

function colors(team: Department, kind?: RoomTheme['kind']) {
  return kind === 'game' || kind === 'robotics' ? labPalettes[kind] : palettes[team]
}

const glyphs = {
  'Security Reviewer': [
    '..xxxxx..',
    'xxxxxxxxx',
    'x...x...x',
    '.x..x..x.',
    '.x..x..x.',
    '..x.x.x..',
    '....x....',
  ],
  'Break Room': ['..x.x...', '.x.x....', '........', 'xxxxxxx.', 'xxxxx..x', 'xxxxxxx.', '.xxx....'],
  'CEO / Orchestrator': [
    'x...x...x',
    'xx.xxx.xx',
    'xxxxxxxxx',
    '.xxxxxxx.',
    '.xxxxxxx.',
    '.........',
    '.xxxxxxx.',
  ],
  Dev: [
    '...x...x....',
    '..x....x.x..',
    '.x....x...x.',
    'x....x.....x',
    '.x...x....x.',
    '..x.x....x..',
    '....x.......',
  ],
  Management: ['...x...', '..xxx..', '.x...x.', 'xxxxxxx', '.x.x.x.', '.x.x.x.', 'xxxxxxx'],
  Art: [
    '.........x.',
    '...x....xxx',
    '..xxx....x.',
    'xxxxxxx....',
    '..xxx...x..',
    '...x...xxx.',
    '........x..',
  ],
  QA: ['..xxxxx..', '...x.x...', '...x.x...', '..x...x..', '.xxxxxxx.', 'xxxxxxxxx', 'xxxxxxxxx'],
  Research: ['...xxx...', '..xxxxx..', '.xxxxxx.x', '..xxx.xx.', '.xx.xxx..', 'x.xxxxx..', '...xxx...'],
}

function room(p: Paint, title: keyof typeof glyphs, dark: boolean, theme?: RoomTheme, right = false) {
  const { rect: r, box: b, ctx } = p
  const suite = title === 'Break Room' || title === 'CEO / Orchestrator'
  const { body, light, joint, floor, accent } = suite
    ? { body: '#6d3940', light: '#cb8962', joint: '#6a3b47', floor: '#a95d4d', accent: '#ffda83' }
    : colors(title, theme?.kind)
  const rnd = randomSequence(574)
  r(0, 0, ROOM, FLOOR, floor)
  for (let j = 0; j < 5; j++) {
    const y = 61 + j * 7
    r(0, y, ROOM, 1, joint)
    for (let i = 0; i < 10; i++) {
      const x = 32 * i + (j % 2) * 16
      r(x, y, 1, 7, joint)
      r(x + 3, y + 2, 3 + rnd(8), 1, joint)
    }
  }
  if (title === 'Management') {
    r(15, 65, ROOM - 30, 29, '#85283a')
    for (const y of [66, 91]) r(15, y, ROOM - 30, 1, accent)
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, 15, ROOM, 79)
  ctx.clip()
  // Original wall art is centered on pixel 252.
  const lab = theme?.kind === 'command' || theme?.kind === 'robotics' || theme?.kind === 'game'
  ctx.translate(suite || lab ? 0 : ROOM / 2 - 252, 15)
  if (title === 'Break Room') cafe(p)
  else if (title === 'CEO / Orchestrator') executive(p)
  else colors(title, theme?.kind).draw(p, theme?.variation)
  ctx.restore()
  if (dark) r(0, 15, ROOM, 81, '#0e0d2724')
  if (!suite) for (let i = 0; i < 4; i++) desk(p, seatX(i), 12, i, title, theme?.kind)
  if (theme) {
    for (let i = 0; i < 15; i++) r(16 + i * 19, 84, 10, 1, '#e4eee57c')
    for (let n = 0; n < 3; n++) {
      for (let j = -2; j <= 2; j++) {
        const dx = 16 + n * 6 + Math.abs(j)
        r(right ? dx : ROOM - dx, 90 + j, 2, 1, '#d4efee')
      }
    }
  }
  if (title === 'CEO / Orchestrator') desk(p, 203, 12, 0, 'Management')
  for (const x of [0, ROOM - 8]) {
    b(x, 0, 8, 79, body, outline)
    r(x + 2, 2, 2, 75, light)
    for (let j = 0; j < 4; j++) {
      b(x - 1, 18 + j * 16, 10, 5, joint, outline)
      r(x + 1, 19 + j * 16, 6, 1, light)
    }
    if (title === 'Art' || title === 'QA') vine(p, x + 3, 15, 39, x + 1)
    if (title === 'Dev' || title === 'Security Reviewer') r(x + 5, 15, 1, 57, lab ? accent : '#ef5afd')
  }
  b(-1, 96, ROOM + 2, 6, joint, outline)
  r(0, 97, ROOM, 1, light)
  for (let x = 2; x < ROOM - 12; x += 26) {
    r(x, 97, 1, 4, outline)
    r(x + 3, 99, 18, 1, x % 3 ? body : accent)
  }
  b(0, 0, ROOM, 15, '#201e36', outline)
  for (let x = 2; x < ROOM; x += 26) {
    r(x, 2, 22, 2, body)
    r(x, 11, 22, 2, body)
    r(x + 1, 7, 20, 1, light)
  }
  const label = (theme?.label ?? title).toUpperCase()
  const glyph = glyphs[title]
  const w = width(label) + glyph[0].length + 4
  const left = Math.floor((ROOM - w) / 2)
  b(left - 12, 0, w + 24, 15, '#17172d', accent)
  for (const x of [left - 17, left + w + 14]) r(x, 4, 3, 7, accent)
  p.stamp(left, 4, glyph, { x: accent })
  p.text(left + glyph[0].length + 4, 4, label, accent)
}

function lift(p: Paint, level: number) {
  const { rect: r, box: b } = p
  b(-24, 0, 48, FLOOR, '#1d1b35', outline)
  for (const x of [-22, -18, 16, 20]) {
    r(x, 0, 2, FLOOR, '#73668f')
    r(x, 0, 1, FLOOR, '#433e67')
  }
  b(-15, 19, 30, 77, '#343759', outline)
  for (let j = 0; j < 6; j++) r(-13, 22 + j * 12, 26, 10, '#414976')
  for (const x of [-13, 12]) r(x, 21, 1, 69, '#96bcfa')
  b(-15, 1, 30, 15, '#0d152b', '#72668f')
  const name = 'F' + level
  p.text(-Math.floor(width(name) / 2), 5, name, '#8cffff')
  for (const x of [-9, 4])
    p.stamp(x, 24, x < 0 ? ['..x..', '.xxx.', 'xxxxx'] : ['xxxxx', '.xxx.', '..x..'], { x: '#8ce4ff' })
  r(-14, 91, 28, 2, '#8ee6f6')
  b(-24, 96, 48, 6, '#574964', outline)
  for (let j = -21; j < 21; j += 6) {
    r(j, 97, 3, 2, '#ffbc6a')
    r(j - 1, 99, 3, 2, '#ffbc6a')
  }
}

export function backdrop(p: Paint, building: Building, light: Daylight) {
  const dark = light.night
  outdoors(p, building.height, light, building.left, building.width)
  const { ctx } = p
  function at(x: number, y: number, fn: () => void) {
    ctx.save()
    ctx.translate(x, y)
    fn()
    ctx.restore()
  }
  const levels = building.basement
  for (let i = 0; i < levels; i++) at(LIFT, floorTop(i), () => lift(p, levels - i))
  at(LEFT, TOP, () => room(p, 'Break Room', dark))
  at(RIGHT, TOP, () => room(p, 'CEO / Orchestrator', dark))
  for (const { team, x, y, offset } of building.rooms)
    at(x, y, () => room(p, team, dark, roomTheme({team,offset}), x >= RIGHT))
  if (!building.rooms.some(r => r.floor === levels - 1 && r.x === RIGHT)) at(RIGHT, floorTop(levels - 1), () => room(p, 'Break Room', dark))
  at(0, floorTop(levels), () => drawBasement(p, dark))
  // Project light across the exposed floor strip in the cached background.
  const { dx, dy, strength } = light.sun
  if (!strength) return
  const tint = '#ffda86' + Math.round(strength * 76).toString(16).padStart(2, '0')
  for (let i = 0; i < levels; i++) {
    for (const wing of floorColumns(building, i)) {
      const opening = glazing(building, i, wing <= LEFT, wing)
      if (!opening) continue
      for (let row = 0; row < 14; row++) {
        const depth = 2.62 + row * 0.159
        let start = -1
        for (let x = 0; x <= ROOM; x++) {
          const u = (x - ROOM / 2) / 26 + dx * depth
          const lit = x < ROOM && aperture(opening, u, dy * depth)
          if (lit && start < 0) start = x
          if (!lit && start >= 0) {
            p.rect(wing + start, floorTop(i) + 82 + row, x - start, 1, tint)
            start = -1
          }
        }
      }
    }
  }
}

export function desk(p: Paint, x: number, y: number, i: number, team: Department, kind?: RoomTheme['kind']) {
  const { rect: r, box: b } = p
  const { body, accent, light } = colors(team, kind)
  r(x - 31, y + 66, 64, 5, '#27142f77')
  r(x - 25, y + 71, 52, 1, '#1e153850')
  b(x - 26, y + 51, 6, 18, body, outline)
  r(x - 25, y + 56, 1, 12, light)
  b(x + 10, y + 54, 17, 15, body, outline)
  for (const j of [0, 1]) {
    b(x + 11, y + 56 + j * 6, 15, 6, body, outline)
    r(x + 12, y + 57 + j * 6, 13, 1, light)
    r(x + 16, y + 58 + j * 6, 5, 1, accent)
  }
  b(x - 29, y + 49, 58, 8, body, outline)
  r(x - 28, y + 50, 56, 3, light)
  r(x - 28, y + 53, 56, 1, outline)
  r(x - 28, y + 54, 56, 1, body)
  if (team === 'Security Reviewer') {
    r(x - 27, y + 54, 54, 1, accent)
    for (let j = 0; j < 3; j++) r(x + 13 + j * 4, y + 60, 2, 1, j === i % 3 ? '#ffb359' : accent)
  } else if (team === 'Dev' || team === 'Research') {
    r(x - 28, y + 54, 56, 1, i % 2 && kind !== 'robotics' ? '#fc6bc7' : accent)
    r(x - 23, y + 57, 2, 9, accent)
  }
  b(x - 13, y + 50, 19, 3, '#cbc9d9', outline)
  for (let j = 0; j < 8; j++) r(x - 11 + j * 2, y + 51, 1, 1, '#655465')
  b(x + 11, y + 46, 5, 5, body, outline)
  b(x + 7, y + 49, 14, 3, light, outline)
  b(x + 3, y + 33, 22, 15, light, outline)
  b(x + 4, y + 34, 20, 12, '#181e38', outline)
  r(x + 8, y + 46, 2, 1, '#7a7785')
}

export function motion(p: Paint, building: Building, time: number) {
  skyMotion(p, time, building.left, building.width)
  const { rect: r } = p
  for (const room of building.rooms) {
    const { x, y, team } = room
    const theme = roomTheme(room)
    if (theme.kind === 'robotics' || theme.kind === 'game' || theme.kind === 'command') {
      labMotion(p, x, y + 15, theme, time)
      continue
    }
    for (let j = 0; j < 3; j++) {
      const u = x + 84 + j * 72
      const phase = time / 640 + j * 3 + x
      if (team === 'Art' || team === 'Research') {
        if (Math.sin(phase) > 0) spark(p, u + 9, y + 36 + Math.round(Math.sin(phase) * 5), '#fff798')
      } else if (team === 'QA') {
        r(u + 2, y + 39 - (Math.floor(time / 210 + j) % 8), 2, 2, '#e6ff9d')
      } else if (team === 'Dev' || team === 'Management') {
        r(u - 1, y + 44, 2, 1, Math.floor(time / 420 + j) % 2 ? '#ffe4a1' : '#ff435b')
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    const j = (Math.floor(time / 210) + i * 3) % 9
    r(LEFT + 33 + Math.round(Math.sin(j)), TOP + 55 - j, 2, 1, '#fffce0')
    r(RIGHT + 104 + 11 * i, TOP + 35, 2, 2, j % 3 ? '#effffd' : '#ffa34a')
  }
}
