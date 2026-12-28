import { aisle, LEFT, LIFT, RIGHT, ROOM, W, order, seatX, type Building } from './layout.ts'
import type { Actor } from './activity.ts'
import { width, type Paint } from './pixels.ts'

const cats = {
  Miso: {
    palette: {
      '#': '#2b1a35',
      f: '#ffa336',
      s: '#cc552c',
      h: '#ffe49c',
      w: '#fff5d6',
      c: '#ff5176',
      e: '#251a38',
    },
  },
  Pepper: {
    palette: {
      '#': '#14112a',
      f: '#39354e',
      s: '#26253e',
      h: '#aaa1d2',
      w: '#fffaff',
      c: '#28eedc',
      e: '#afff94',
    },
  },
}
type Cat = keyof typeof cats
const ride = 1150

// Both cats visit each side of a floor before boarding. The last lift trip
// returns to the café. Sampling elapsed time keeps pause and redraws deterministic.
export function catPosition(building: Building, name: Cat, time: number) {
  const floors = building.basement // Server equipment is off limits, including on overflow layouts.
  const extra = Math.max(-building.left, building.left + building.width - W)
  const visit = 10000 + extra * 20
  const floorTime = visit * 2 + ride
  const period = floors * floorTime + (floors - 2) * ride
  // Include the extra return-lift time for each pair of overflow floors.
  // Otherwise both cats eventually meet in the lift in a tall office.
  const midway = Math.floor(floors / 2)
  const offset = name === 'Miso' ? 4200 : midway * floorTime + 1450 + (midway - 2) * ride
  const lap = Math.floor((time + offset) / period)
  const t = time + offset - lap * period
  const floor = Math.min(floors - 1, Math.floor(t / floorTime))
  const step = t - floor * floorTime
  const side = (name === 'Miso' ? -1 : 1) * (step < visit ? 1 : -1)
  if (step >= visit * 2) {
    const next = (floor + 1) % floors
    const progress = (step - visit * 2) / (ride * Math.abs(next - floor))
    const y = Math.round(aisle(floor) + (aisle(next) - aisle(floor)) * progress)
    return { x: LIFT, y, facing: -side, action: 'ride' as const, progress: undefined }
  }
  const local = step % visit
  // One pause on each leg. The two cats cover different desks, changing
  // partners every lap. The lift and far end stay on schedule.
  const outward = local < visit / 2
  const leg = Math.min(local, visit - local)
  const span = floor && floor <= order.length / 2
    ? (side < 0 ? -building.left : building.left + building.width - W) : 0
  const walk = (name === 'Miso' ? 3400 : 3200) + span * 10
  const far = floor === 0 ? (side > 0 ? 227 : 264) : LIFT - LEFT - 48 + span
  // Pepper starts halfway down the building. Its first upstairs visits
  // belong to the same round as Miso's first trip through those rooms.
  const round = lap - Number(name === 'Pepper' && floor < midway)
  const slot = round + (name === 'Miso' ? 0 : 2) + (outward ? 0 : 1)
  const column = Math.floor(Math.max(0, round) / 4) % (span / ROOM + 1)
  const desk = (side < 0 ? LEFT : RIGHT) + side * column * ROOM + seatX(slot % 4) - 7
  const target = floor ? desk : side < 0 ? LEFT + 104 + (slot % 5) * 43 : RIGHT + 203 - 7
  const stop = Math.abs(target - LIFT) - 20
  const start = (stop / far) * walk
  const pause = !floor && side > 0 && !outward ? 0 : visit / 2 - walk - 180
  const paused = leg >= start && leg < start + pause
  const elapsed = leg - Math.min(pause, Math.max(0, leg - start))
  const x = LIFT + side * Math.round(Math.min(1, elapsed / walk) * far)
  const fraction = paused ? (leg - start) / pause : undefined
  return {
    x,
    y: aisle(floor),
    facing: outward ? side : -side,
    action: elapsed < walk && !paused ? ('walk' as const) : ('rest' as const),
    progress: fraction === undefined ? undefined : outward ? fraction : 1 - fraction,
  }
}

// Only greet a stationary person actually present beside the cat. A chair
// reservation alone cannot produce a greeting. This never advances agent state.
export function greeting(pose: ReturnType<typeof catPosition>, actors: readonly Actor[]) {
  if (pose.progress === undefined || pose.action !== 'rest') return
  let visitor: Actor | undefined
  let distance = 32
  for (const actor of actors) {
    if (actor.action === 'walking' || actor.action === 'riding' || Math.abs(actor.y - pose.y) > 15) continue
    const gap = Math.abs(actor.x - pose.x)
    if (gap < distance) {
      visitor = actor
      distance = gap
    }
  }
  if (!visitor) return
  const progress = pose.progress
  const reach = Math.min(1, 4 * progress, 4 * (1 - progress))
  const facing = Math.sign(visitor.x - pose.x) || pose.facing
  return { visitor, facing, progress, reach }
}

const body = [
  '..############..',
  '.#hhhsshhshhhc#.',
  '#ffffssfssfffcw#',
  '#fssffsfsffffcww',
  '#fsffffffffwwwww',
  '#sfffwwwwwwwww##',
  '.####wwwwww###..',
  '.....######.....',
]
const face = [
  '.#.......#.',
  '.##.....##.',
  '.#h#####h#.',
  '.#fhffshf#.',
  '#ffffsffff#',
  '#fffffwfff#',
  '#ffefwweff#',
  '#ffewwwefw#',
  '.#wwwcwww#.',
  '..#######..',
]
const tail = [
  ['.###...', '#hwh#..', '#sf#...', '.#ff#..', '..#ss#.', '...#ff#', '....##.'],
  ['...###.', '..#whh#', '..#fs#.', '..#ff#.', '...#ss#', '...#ff#', '....##.'],
]
const heart = ['.cc.cc.', 'cwwcccc', 'ccccccc', '.ccccc.', '..ccc..', '...c...']
const stride = [-1, 0, 1, 0]

function drawCat(p: Paint, building: Building, name: Cat, time: number, actors: readonly Actor[]) {
  const pose = catPosition(building, name, time)
  const { x, y, action } = pose
  const hello = greeting(pose, actors)
  const facing = hello?.facing ?? pose.facing
  const { palette } = cats[name]
  const { ctx, rect, stamp } = p
  const frame = Math.floor(time / (name === 'Miso' ? 108 : 86))
  const walking = action === 'walk'
  const stretch = !hello && action === 'rest' && name === 'Miso'
  const groom = !hello && action === 'rest' && name === 'Pepper'
  const bob = walking ? frame % 2 : 0
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(facing, 1)
  if (action === 'ride') {
    p.box(-15, 0, 30, 4, '#7ccff4', palette['#'])
    rect(-13, 1, 26, 1, '#dcfcff')
  }
  rect(-10, -1, 21, 2, '#180e3388')
  // Alternate diagonal pairs of white socks. Pepper lifts a paw to wash.
  for (let i = 0; i < 4; i++) {
    const phase = (frame + (i === 1 || i === 2 ? 2 : 0)) % 4
    const foot = [-8, -5, 2, 5][i] + (walking ? stride[phase] : stretch && i > 1 ? 3 : 0)
    const up = walking && phase === 1 ? 1 : groom && i === 3 ? 3 + (frame % 6 < 3 ? 2 : 0) : 0
    p.box(foot, -5 - up, 4, 5, palette.s, palette['#'])
    rect(foot + 1, -2 - up, 3, 1, palette.w)
  }
  stamp(-14, -13 - bob, tail[Math.floor(frame / 3) % 2], palette)
  stamp(-9, -10 - bob, body, palette)
  const nuzzle = hello ? Math.round(hello.reach * (2 + Math.sin(hello.progress * Math.PI * 4))) : 0
  const headY = stretch ? -11 : groom ? -13 + (frame % 6 < 3 ? 1 : 0) : -15 - bob - nuzzle
  const headX = stretch ? 4 : 2 + nuzzle
  stamp(headX, headY, face, palette)
  if (name === 'Pepper') {
    rect(headX + 5, headY + 4, 1, 3, palette.w)
    rect(headX + 6, headY + 5, 1, 2, palette.w)
    stamp(0, -8 - bob, ['c...c', 'ccwcc', 'c...c'], palette)
  }
  if (groom || nuzzle || frame % 39 < 2) {
    for (const eye of [3, 7]) {
      rect(headX + eye, headY + 6, 1, 1, palette.f)
      rect(headX + eye - 1, headY + 7, 2, 1, palette.e)
    }
  }
  if (groom) p.box(8, -6 - (frame % 6 < 3 ? 1 : 0), 5, 4, palette.w, palette['#'])
  if (hello) p.box(8 + nuzzle, -5 - nuzzle, 5, 4, palette.w, palette['#'])
  ctx.restore()
  if (hello) {
    const label = name + ' purrs'
    const w = width(label) + 6
    const left = facing > 0 ? x - w + 9 : x - 9
    const rise = Math.round(hello.progress * 11)
    ctx.save()
    ctx.globalAlpha *= hello.reach
    p.box(left, y - 30, w, 11, palette['#'], palette.c)
    p.text(left + 3, y - 28, label, palette.w)
    const seated = hello.visitor.action === 'typing' || hello.visitor.action === 'resting'
    const destination = seated ? hello.visitor.x : x + facing * 14
    const travel = Math.round(facing * 12 + (destination - x - facing * 12) * hello.progress)
    stamp(x + travel - 3, y - 17 - rise, heart, palette)
    ctx.restore()
  }
}

export function drawCats(p: Paint, building: Building, time: number, actors: readonly Actor[] = []) {
  drawCat(p, building, 'Miso', time, actors)
  drawCat(p, building, 'Pepper', time, actors)
}
