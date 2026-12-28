import { roomTheme } from './roomThemes.ts'
import { type Paint, painter, ink, width, paper } from './pixels.ts'
import type { Actor } from './activity.ts'
import { aisle, floorTop, LIFT, type Building, type Seat } from './layout.ts'
import { arms, character } from './characters.ts'
import { desk, motion } from './office.ts'
import { catPosition, drawCats, greeting } from './cats.ts'
import { deskItem } from './decor.ts'
import { drawDeskItem } from './pixelItems.ts'
import { basementMotion, type OfficeService } from './serverRoom.ts'

export const colors = { working: '#48cb85', idle: '#9fa5b1', waiting: '#ffbf36', error: '#fa5a57' }
function label(p: Paint, seat: Seat, selected: boolean, dark: boolean) {
  const { x, y, agent } = seat
  let name = agent.name
  const maxWidth = 45
  while (width(name) > maxWidth) name = name.slice(0, -2) + '.'
  const w = width(name) + 25
  const left = x - 1 - Math.floor(w / 2)
  const night = dark && !selected
  p.rect(left + 1, y + 10, w, 13, '#111128')
  p.box(
    left,
    y + 9,
    w,
    13,
    selected ? '#ffdb48' : night ? '#191a30' : paper,
    agent.rank === 'lead' || agent.rank === 'ceo' ? '#ffce59' : night ? '#c7c2e2' : ink,
  )
  if (agent.rank === 'lead' || agent.rank === 'ceo') {
    p.stamp(left - 4, y + 12, ['...x...', '..xxx..', 'xxxxxxx', '.xxxxx.', '.xx.xx.', 'x.....x'], {
      x: '#ffd65c',
    })
  }
  const palette = { '#': night ? '#070812' : ink, c: colors[agent.status], b: '#a1d8fb', o: '#ffc975' }
  const badge =
    agent.status === 'waiting'
      ? ['..###..', '.#ccc#.', '#cc#cc#', '#cc##c#', '#ccccc#', '.#ccc#.', '..###..']
      : agent.status === 'error'
        ? ['.#####.', '#cc#cc#', '#cc#cc#', '#cc#cc#', '#ccccc#', '#cc#cc#', '.#####.']
        : ['.......', '..###..', '.#ccc#.', '.#ccc#.', '.#ccc#.', '..###..', '.......']
  p.stamp(left + 2, y + 12, badge, palette)
  p.text(left + 11, y + 12, name, night ? paper : ink)
  if (agent.modelType === 'unknown') p.text(left + w - 8, y + 12, '?', night ? paper : ink)
  else
    p.stamp(
      left + w - 11,
      y + 12,
      agent.modelType === 'cloud'
        ? ['.........', '...###...', '..#bbb#..', '.##bbb##.', '#bbbbbbb#', '#bbbbbbb#', '.#######.']
        : ['....#....', '...#o#...', '..#ooo#..', '.#ooooo#.', '##o###o##', '.#o#.#o#.', '.###.###.'],
      palette,
    )
}
function person(p: Paint, seat: Seat, time: number, nod: number) {
  const { x, y, agent, index } = seat
  const bob = Math.floor(time / 1100 + index * 0.41) % 2
  p.box(x - 19, y + 37, 23, 22, '#53465c')
  p.rect(x - 18, y + 39, 2, 14, '#827592')
  p.box(x - 10, y + 59, 5, 8, '#585364')
  p.box(x - 18, y + 65, 20, 3, '#675365')
  for (const offset of [-17, -2]) {
    p.box(x + offset, y + 67, 3, 3, '#6b6875')
    p.box(x + offset + 3, y + 53, 6, 10, '#354065')
    p.box(x + offset + 3, y + 62, 8, 4, '#635068')
  }
  character(p, x - 7, y + 26, agent, bob + nod)
}
const apps: Record<string, [string, string]> = {
  codex: ['CX', '#8fffe7'],
  'claude code': ['CC', '#ff9870'],
  opencode: ['OC', '#caafff'],
  ue5: ['UE5', '#fff7ec'],
  'unreal engine': ['UE5', '#fff7ec'],
  'unreal engine 5': ['UE5', '#fff7ec'],
  'vs code': ['VS', '#5ad1ff'],
  vscode: ['VS', '#5ad1ff'],
  ci: ['CI', '#6effa2'],
  playwright: ['PW', '#acff71'],
  audit: ['SEC', '#7bffd3'],
  jupyter: ['JUP', '#ffa35b'],
  roadmap: ['MAP', '#ffd567'],
  browser: ['WEB', '#83ceff'],
  krita: ['K', '#ef9df6'],
  aseprite: ['PIX', '#e590fe'],
  jira: ['JIR', '#8bb4ff'],
  calendar: ['CAL', '#f4cc62'],
}
function monitor(p: Paint, s: Seat, active: boolean, time: number) {
  const x = s.x + 5,
    y = s.y + 35,
    tool = (s.agent.tool?.trim() || s.agent.harness).toLowerCase()
  p.rect(x, y, 18, 10, '#121933')
  const driver = s.agent.harness.toLowerCase()
  const [tag, color] = Object.hasOwn(apps, driver) ? apps[driver] : [driver.slice(0, 2).toUpperCase(), '#cfcede']
  p.rect(x + 3, y + 11, 2, 1, colors[s.agent.status])
  if (!active || (driver !== tool && Math.floor(time / 2500) % 2)) {
    p.text(x + Math.floor((18 - width(tag)) / 2), y + 2, tag, active ? color : '#9baec7')
    return
  }
  if (tool === 'blender') {
    p.stamp(
      x + 2,
      y + 1,
      [
        '.....oo.......',
        '......ooo.....',
        '.oooooooooo...',
        '....oowwwwoo..',
        '..ooowbbbbwo..',
        '.oo.oowwwwoo..',
        '......ooooo...',
        '.......ooo....',
      ],
      { o: '#ff972d', b: '#2384fa', w: paper },
    )
  } else if (tool === 'terminal') {
    p.stamp(x + 3, y + 2, ['xx....', '.xx...', '..xx..', '.xx...', 'xx....'], { x: '#6dff9c' })
    if (Math.floor(time / 490) % 2) p.rect(x + 9, y + 7, 6, 1, '#6dff9c')
  } else if (tool === 'mission control') {
    p.stamp(
      x + 2,
      y + 1,
      [
        '.....yyyy....',
        '.....yyyy....',
        '......yy.....',
        '.yyyyyyyyyyy.',
        '.y....y....y.',
        'ccc..ccc..ccc',
        'ccc..ccc..ccc',
      ],
      { c: '#95eafe', y: '#ffce59' },
    )
  } else if (tool) {
    const [name, c] = (Object.hasOwn(apps, tool) ? apps[tool] : undefined) ?? [
      tool.toUpperCase().slice(0, 3),
      '#dddafa',
    ]
    p.text(x + Math.floor((18 - width(name)) / 2), y + 2, name, c)
  } else {
    for (let j = 0; j < 4; j++)
      p.rect(x + 2 + (j % 2) * 2, y + 2 + j * 2, 7 + j, 1, j % 2 ? '#a5d9ff' : '#7ce6b0')
  }
}

function bubble(p: Paint, x: number, y: number, alert: boolean) {
  const bg = alert ? '#f84750' : paper
  p.box(x - 7, y - 6, 15, 12, bg)
  p.rect(x - 2, y + 5, 5, 2, bg)
  p.rect(x - 1, y + 7, 2, 2, bg)
  if (alert) {
    p.rect(x - 1, y - 4, 3, 5, paper)
    p.rect(x - 1, y + 2, 3, 2, paper)
  } else for (let j = 0; j < 3; j++) p.rect(x - 4 + j * 4, y, 2, 2, ink)
}

function standing(p: Paint, a: Actor, time: number, selected: boolean, nod: number) {
  const { ctx, rect: r, box: b } = p
  const x = Math.round(a.x),
    y = Math.round(a.y)
  const { agent } = a.seat
  const stride = a.action === 'walking' ? Math.floor(time / 145) % 2 : 0
  const sipping = a.action === 'coffee' && Math.floor(time / 950 + a.seat.x) % 4 === 0
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(a.facing, 1)
  if (a.action === 'riding') {
    b(-15, -41, 30, 44, '#247096', '#9fcaff')
    r(-13, -39, 26, 36, '#253862')
    r(-13, -38, 26, 2, '#7af5fa')
  }
  r(-11, -1, 23, 3, '#211a3966')
  for (const i of [-1, 1]) {
    const leg = i * (stride ? 6 : 4)
    b(leg - 2, -9, 6, 8, '#424963')
    b(leg - 2, -4 + (stride && i === 1 ? -2 : 0), 8, 4, '#775162')
  }
  const bob = a.action === 'coffee' ? Math.floor(time / 890 + a.seat.x) % 2 : 0
  character(p, 0, -33 - stride, agent, bob + nod)
  arms(p, 0, -13 - stride, agent, sipping ? 1 : stride)
  if (a.action === 'coffee') {
    if (agent.chatting && Math.floor(time / 1000) % 2 === (a.facing > 0 ? 1 : 0)) bubble(p, 16, -30, false)
    const h = sipping ? -21 : -16
    b(13, h + 1, 5, 5, '#b07750')
    b(7, h, 9, 8, '#fff5cf')
    r(8, h + 1, 7, 2, '#884c36')
    r(9, h + 5, 5, 1, '#e48844')
    const steam = Math.floor(time / 200) % 6
    r(11 + (steam % 2), h - 2 - steam, 2, 2, paper)
  } else if (a.action === 'talking') {
    bubble(p, 0, -42, agent.status === 'error')
    if (Math.floor(time / 980) % 2) bubble(p, 25, -50, false)
  } else if (agent.status === 'error') {
    bubble(p, 0, -42, true)
  } else if (agent.status === 'waiting') {
    b(-4, -44, 10, 10, '#ffce5a')
    r(0, -42, 1, 4, ink)
    r(0, -39, 3, 1, ink)
  }
  ctx.restore()
  if ((a.action === 'coffee' && a.y < aisle(0) && a.x < LIFT) || (selected && a.action !== 'talking')) {
    let name = agent.name
    while (width(name) > 34) name = name.slice(0, -2) + '.'
    const w = width(name) + 6
    const u = x - Math.floor(w / 2)
    b(u, y - 49, w, 12, selected ? '#ffda4d' : '#241d35', selected ? ink : '#ffdeb3')
    p.text(u + 3, y - 47, name, selected ? ink : paper)
  }
}

export interface View {
  dark: boolean
  services?: readonly OfficeService[]
  monitorId?: string
  selected?: string
  matches: Set<string>
}
const wiring = {
  Dev: '#58ffff',
  Management: '#ffce69',
  Art: '#ffa8f7',
  QA: '#c2ff73',
  'Security Reviewer': '#6affcc',
  Research: '#e5b0ff',
}
// Route the reporting lines below desks and through the lift rails.
function links(p: Paint, building: Building, view: View) {
  const { ctx, rect: r } = p
  for (const { parent, child } of building.links) {
    const focused = view.selected === parent.agent.id || view.selected === child.agent.id
    const matched = view.matches.has(parent.agent.id) && view.matches.has(child.agent.id)
    ctx.globalAlpha = focused ? 1 : !matched || view.selected ? 0.1 : 0.48
    const c = wiring[child.agent.department]
    const y = parent.y + 75,
      v = child.y + (parent.floor === child.floor ? 75 : 79)
    const x = parent.x - 6,
      u = child.x - 6
    const shaft = parent.floor === child.floor ? x : LIFT + (u < LIFT ? -1 : 1) * (15 + (child.floor % 6))
    for (let j = Math.min(x, shaft); j < Math.max(x, shaft); j += 5) r(j, y, 2, 1, c)
    for (let j = Math.min(y, v); j < Math.max(y, v); j += 5) r(shaft, j, 1, 2, c)
    for (let j = Math.min(shaft, u); j < Math.max(shaft, u); j += 5) r(j, v, 2, 1, c)
    r(x - 1, y - 1, 3, 3, c)
    r(u - 1, v - 1, 3, 3, c)
  }
  ctx.globalAlpha = 1
}
export function render(
  ctx: CanvasRenderingContext2D,
  bg: CanvasImageSource,
  building: Building,
  actors: Actor[],
  time: number,
  view: View,
) {
  const p = painter(ctx)
  ctx.drawImage(bg, 0, 0)
  ctx.save()
  ctx.translate(-building.left, 0)
  motion(p, building, time)
  basementMotion(p, floorTop(building.basement), time, view.services)
  const nearby = actors.filter(a => view.matches.has(a.seat.agent.id) || view.selected === a.seat.agent.id)
  const visits = (['Miso', 'Pepper'] as const).map(name => greeting(catPosition(building, name, time), nearby))
  const nod = (actor: Actor) => {
    const visit = visits.find(v => v?.visitor === actor)
    return visit ? Math.round(visit.reach * (1 + .8 * Math.sin(visit.progress * Math.PI * 4))) : 0
  }
  for (const actor of actors) {
    const seat = actor.seat
    const { agent, x, y, index } = seat
    const selected = view.selected === agent.id
    const active = actor.action === 'typing'
    if (active || actor.action === 'resting') {
      person(p, seat, time, nod(actor))
      desk(p, x, y, index, agent.department, roomTheme({ team: agent.department, offset: seat.roomOffset ?? 0 }).kind)
      arms(p, x - 7, y + 47, agent, active ? Math.floor(time / 170 + index * 0.7) % 2 : -1)
      if (!active) {
        p.box(x - 18, y + 44, 7, 7, '#fff4c4')
        p.rect(x - 17, y + 45, 5, 2, '#834333')
      }
    }
    drawDeskItem(p, x, y, deskItem(agent))
    monitor(p, seat, active, time)
    if (view.monitorId === agent.id) {
      ctx.save()
      ctx.strokeStyle = '#ffdc59'
      ctx.lineWidth = 2
      ctx.strokeRect(x + 3, y + 33, 22, 15)
      ctx.restore()
    }
    label(p, seat, selected, view.dark)
    if (selected) {
      p.stamp(x - 11, y + 22, ['#########', '.#######.', '..#####..', '...###...', '....#....'], { '#': ink })
      p.stamp(x - 9, y + 22, ['yyyyy', '.yyy.', '..y..'], { y: '#ffdb48' })
    } else if (!view.matches.has(agent.id)) {
      ctx.globalAlpha = 0.77
      ctx.drawImage(bg, x - 35 - building.left, y, 70, 72, x - 35, y, 70, 72)
      ctx.globalAlpha = 1
    }
  }
  links(p, building, view)
  drawCats(p, building, time, nearby)
  for (const actor of actors) {
    if (actor.action === 'typing' || actor.action === 'resting') continue
    const id = actor.seat.agent.id
    ctx.globalAlpha = view.matches.has(id) || view.selected === id ? 1 : 0.3
    standing(p, actor, time, view.selected === id, nod(actor))
    ctx.globalAlpha = 1
  }
  ctx.restore()
}
