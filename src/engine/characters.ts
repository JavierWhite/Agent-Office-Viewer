import type { Agent } from '../types/agent.ts'
import { beardStyle, cosplayDesign, genderOf, isLuna } from './identity.ts'
import { ink, type Paint } from './pixels.ts'
import { teamCoat, teamSleeve } from './pixelUniforms.ts'
import { colorways } from './world/wardrobe.ts'

export const lunaColors = {
  hair: '#ff9987',
  low: '#b75552',
  high: '#ffd0a9',
  eye: '#934fc3',
  skin: '#ffdfd1',
} as const

const looks = [
  ['#392d3e', '#594058', '#865b68', 0],
  ['#9c3930', '#e86734', '#ffa456', 0],
  ['#443e82', '#6d69c9', '#a19fea', 1],
  ['#2a2842', '#444460', '#776581', 2],
  ['#573533', '#92503c', '#c7794a', 1],
  ['#a15c30', '#ec9e42', '#ffda73', 0],
  ['#2c4052', '#376579', '#579099', 0],
  ['#713249', '#b94c5d', '#ed7777', 2],
  ['#533275', '#9953b3', '#cc86df', 0],
  ['#204353', '#237778', '#46b6a6', 1],
  ['#9c416e', '#e66891', '#ffacc1', 0],
  ['#4d3032', '#754234', '#aa5c39', 1],
  ['#275253', '#468455', '#81d57a', 0],
  ['#562936', '#a44d3d', '#e27e4b', 1],
  ['#4c3450', '#b34257', '#ff837f', 2],
  ['#493c68', '#9f87de', '#e5d5ff', 0],
  ['#2b3d68', '#3553a9', '#678efc', 1],
  ['#94493e', '#e38954', '#ffd66a', 0],
  ['#273449', '#455053', '#6e838a', 2],
  ['#283146', '#317775', '#57bfab', 0],
  ['#654070', '#a356a2', '#ee86cd', 1],
  ['#555080', '#968ce0', '#ebcbf8', 0],
  ['#352644', '#464074', '#7162a1', 1],
  ['#623845', '#b15b61', '#ff9977', 2],
  ['#3e405c', '#9ba5c4', '#fff3dc', 1],
] as const
const skin = [
  ['#ffcd98', '#ed946d'],
  ['#df9265', '#b6614b'],
  ['#a25944', '#804137'],
]
const shirts = {
  Dev: ['#342660', '#5c54b0', '#50fffe'],
  Management: ['#282432', '#4e464e', '#ffcc58'],
  Art: ['#5b397e', '#a365bd', '#ffcb76'],
  QA: ['#769ea4', '#d9f9de', '#9ffa65'],
  'Security Reviewer': ['#283662', '#428494', '#fcb951'],
  Research: ['#493879', '#8a72cd', '#ffacd5'],
}
const head = [
  '.......######.......',
  '....###hhhhhh##.....',
  '...#hhHHHHHHHhh#....',
  '..#hHLLHHHHLLHHH#...',
  '.#hHHHHHHHHHHHHHH#..',
  '.#HHHHHHHHHHHHHHH#..',
  '#hHHHHHHHHHHHHhHHh#.',
  '#hHHHHhHHHHhHhfhhH#.',
  '#dHHHhfhHhhfhfsffh#.',
  '#dhHhffshsffsffffh#.',
  '.#dhhffffffffffffh#.',
  '.#dhsfff##ffff##f#..',
  '.#ssfsss##ffff##f#..',
  '..#sfsss##ffff##f#..',
  '...#ssffrrfffffrr#..',
  '...#dsffffffffffs#..',
  '....##ssfffffffss#..',
  '......###########...',
]
export function avatarIndex(agent: Agent) {
  return agent.avatar ?? Array.from(agent.id).reduce((v, c) => (v * 31 + c.charCodeAt(0)) % looks.length, 0)
}

// A unique 5x5 pin for each teammate, reused by the roster and floor sprites.
const pins = [
  '0011001000111110010001100',
  '0010001110111110111000100',
  '0011000100011000100011000',
  '1010101010101010101010101',
  '1000101010001000110011000',
  '0111010001101011000101110',
  '1000111011101011000110001',
  '0010001110111111010111111',
  '0010010101011101010100100',
  '0111011000110001100001110',
  '0111010101100011010101110',
  '1111110001101011000111111',
  '0010000100011101000101110',
  '1010101110111110010000100',
  '0010001110100010111000100',
  '1111100010001000100011111',
  '1111110111101110111000100',
  '0111010001111111101111111',
  '0111010001100010111000001',
  '1101110101001001010111011',
  '0010000100111110010000100',
  '0110010011101011100100110',
  '1101100100011100010011011',
  '1000110001010100101000100',
]
export function distinctVisitors(agents: Agent[]) {
  const used = new Set<number>()
  return agents.map((a) => {
    let accent = Array.from(a.id).reduce((n, c) => (31 * n + c.charCodeAt(0)) & 65535, 7)
    while (used.has(accent)) accent++
    used.add(accent)
    return { ...a, accent }
  })
}
export function appearance(agent: Agent) {
  const id = avatarIndex(agent)
  const [d, hair, L, tone] = looks[id]
  const shade = agent.accent
  const luna = isLuna(agent)
  if (luna) {
    const summer = (agent.outfit ?? 'summer') === 'summer'
    const palette = agent.colorway && agent.colorway !== 'classic' ? colorways[agent.colorway] : undefined
    const uniform = agent.outfit === 'dress' ? '#155450' : '#3b393f'
    return {
      id, shade, luna, summer,
      d: lunaColors.low, H: lunaColors.hair, L: lunaColors.high, f: lunaColors.skin, s: '#f5ae98',
      dark: summer ? '#b12736' : (palette?.[0] ?? uniform),
      mid: summer ? '#e94445' : (palette?.[1] ?? (agent.outfit === 'dress' ? '#267568' : '#5c5665')),
      light: summer ? '#ffe4c8' : (palette?.[2] ?? '#ffd992'),
    }
  }
  const H =
    shade === undefined
      ? hair
      : 'hsl(' + (shade % 360) + ' 58% ' + (36 + (Math.floor(shade / 360) % 25)) + '%)'
  const [f, s] = skin[tone]
  const [dark, mid, light] = shirts[agent.department]
  return { id, shade, d, H, L, f, s, dark, mid, light, luna, summer: false }
}

// Centered 24 by 26 sprite shared by walking and seated agents.
export function character(p: Paint, x: number, y: number, agent: Agent, bob = 0) {
  const { id, shade, d, H, L, f, s, dark, mid, light, luna, summer } = appearance(agent)
  const { rect: r, box: b, stamp } = p
  const palette = { '#': ink, d, h: d, H, L, s, f, r: '#e57b6f', Y: '#ffdc61', W: '#fff8dd' }
  const top = y + bob
  const longHair = genderOf(agent) === 'female'
  if (longHair) {
    b(x - 10, top + 8, 20, 13, d)
    r(x - 9, top + 10, 2, 9, H)
    r(x + 7, top + 10, 2, 10, H)
    r(x - 9, top + 16, 1, 2, L)
    r(x + 8, top + 15, 1, 3, L)
  }
  const team = agent.outfit === 'team'
  const costumeLook = agent.outfit === 'cosplay' ? cosplayDesign(agent) : undefined
  if (team) teamCoat(p, x, y, agent.department)
  else if (costumeLook) {
    const { cloth, facing, accent } = costumeLook
    b(x - 7, y + 17, 16, 9, cloth)
    stamp(x - 6, y + 18, [
      'aaaaff..ffaaaa', 'fffffaffaaffff', '..fffaWWafff..', '...ffaWWaff...',
      '....ffafff....', 'aaaaaaffaaaaaa', 'fff..ffff..fff',
    ], { f: facing, a: accent, W: '#fff6db' })
  } else {
    b(x - 7, y + 17, 16, 9, dark)
    r(x - 5, y + 18, 13, 7, mid)
    r(x - 4, y + 18, 11, 1, light)
    r(x, y + 18, 4, 2, dark)
    r(x + 1, y + 18, 2, 1, f)
    r(x - 5, y + 21, 1, 4, dark)
    r(x + 5, y + 21, 1, 4, dark)
  }
  stamp(x - 10, top, head, palette)
  const beard = beardStyle(agent)
  if (beard === 'jaw') stamp(x - 5, top + 14, ['hH........Hh', 'dhhh..f..hhd', '.dhhHHhhHhd.'], palette)
  if (beard === 'chin') stamp(x - 1, top + 15, ['Hh..hH', '.dhhd.'], palette)
  if (luna) {
    // Her swept fringe and longer side layers stay visible at desk scale.
    stamp(x - 12, top + 6, ['..#H', '.#HH', '#HLH', '##Hh', '.#Hh', '..#H', '..#H', '.#LH', '#HHh', '.##h'], palette)
    stamp(x + 7, top + 6, ['hH#', 'HHH#', 'hHLH#', 'hHH##', 'hH#', 'hHL#', '.#H#', '.#LH#', '.#H##', '.##'], palette)
    for (const offset of [-2, 4]) r(x + offset, top + 12, 2, 2, lunaColors.eye)
    if (summer) {
      stamp(x - 6, top + 1, ['.#####..#####.', '#Wvvv####Wvvv#', '#vvv#....#vvv#', '.###......###.'], {
        ...palette, v: '#643949',
      })
      r(x, y + 19, 4, 4, ink)
      r(x - 4, y + 19, 2, 2, light)
      r(x + 5, y + 21, 2, 2, light)
      r(x - 5, y + 24, 12, 1, '#304567')
    }
    return
  }
  if (!longHair && [0, 3, 6, 11, 13, 16, 18, 22].includes(id)) {
    stamp(x - 8, top - 1, ['..###..##..#', '##HHH##HH##H#', '#hHLLHHHHHHHh#', '.hHHHHHHHHHHH'], palette)
  }
  if (longHair && [1, 7, 10, 14, 19, 23].includes(id)) {
    stamp(
      x - 12,
      top - 1,
      ['..####..', '.#HLLH#.', '#HLLHHH#', '#HHHHHh#', '#hHHHhh#', '.#hhhYY#', '..###YY.'],
      palette,
    )
    r(x - 8, top + 8, 2, 8, H)
    r(x - 8, top + 8, 1, 5, L)
  }
  if ([2, 5, 8, 12, 15, 17, 20].includes(id)) {
    stamp(
      x - 11,
      top + 4,
      ['.##....', '#Hh####', '#HHHHh#', '#HHLLH#', '#HHHHHH', '#hHHHhh', '#dhhhff', '#dhhfff', '.##hff.'],
      palette,
    )
    if (id === 5) r(x + 4, top + 6, 4, 2, '#e24b51')
  }
  if (agent.department === 'Security Reviewer' || agent.department === 'Dev') {
    const band = agent.department === 'Security Reviewer' ? '#f3a946' : id % 2 ? '#fc4bbb' : '#48f7ff'
    r(x - 7, top + 1, 2, 8, ink)
    r(x - 6, top + 2, 1, 7, band)
    b(x - 11, top + 8, 6, 7, band)
    r(x - 10, top + 9, 2, 4, '#9bb9cf')
    r(x - 5, top + 14, 1, 2, ink)
    r(x - 4, top + 15, 3, 1, ink)
  }
  if ([3, 4, 8, 13, 18, 21, 24].includes(id)) {
    for (const u of [-4, 3]) {
      b(x + u, top + 10, 6, 5, '#795364')
      r(x + u + 1, top + 11, 4, 2, '#fce6cb')
      r(x + u + 2, top + 11, 2, 3, ink)
    }
    r(x - 6, top + 11, 2, 1, ink)
    r(x + 2, top + 11, 1, 1, ink)
  }
  if (agent.rank === 'ceo') {
    if (!team) {
      r(x + 1, y + 19, 2, 5, '#ffd861')
      r(x - 4, y + 20, 3, 1, '#fff7e3')
    }
    return
  }
  const neon = id % 2 ? '#ff72da' : '#53f4ff'
  const costume = {
    '#': '#151325',
    o: '#ae6743',
    g: '#ffdb72',
    c: neon,
    b: '#404060',
    p: '#7e52af',
    m: '#dca5ef',
    w: '#f1ffed',
    r: '#e34749',
  }
  switch (agent.department) {
    case 'Dev':
      r(x - 10, top + 10, 4, 2, neon)
      if (id % 2 === 0) {
        b(x - 5, top + 10, 14, 4, '#313050', '#131529')
        r(x - 4, top + 11, 12, 1, neon)
        r(x + 4, top + 11, 2, 2, '#eeffff')
      } else {
        r(x + 3, top + 4, 5, 1, neon)
        r(x + 4, top + 6, 4, 1, neon)
        r(x + 5, top + 14, 3, 1, neon)
      }
      break
    case 'Management':
      stamp(
        x - 10,
        top - 2,
        [
          '...##############...',
          '..#bbbbbbbggrbbbb##.',
          '.#bbbbbbbggggbbbbb#.',
          '.#bbbbbbbbggbbbbbb#.',
          '..#rrrrrrrrrrrrrr#..',
          '..#gggggggggggggg#..',
          '...#################',
          '.......###########..',
        ],
        costume,
      )
      if (!team && !costumeLook) {
        r(x, top + 18, 2, 4, '#c42f38')
        r(x + 3, top + 19, 2, 1, '#ffcf60')
      }
      break
    case 'Art':
      stamp(x - 13, top + 8, ['##....', '#oo###', '.#gggo', '..#oog', '...##g'], costume)
      if (id % 2 === 0) {
        stamp(
          x - 12,
          top - 3,
          [
            '...........######.......',
            '.........##mmmmpp##.....',
            '.......##mpppppp###.....',
            '......#mpppppgpp#.......',
            '.....#mpppppgggpp#......',
            '....#mpppppppgpppp#.....',
            '...#ggggggggggggggg#....',
            '..#ooooooooooooooooo#...',
            '.######################.',
            '##mpppppppppppppppppppp#',
            '.######################.',
          ],
          costume,
        )
      } else {
        stamp(
          x - 9,
          top + 1,
          ['.g.....g......g..', '.gg...gcg....gg..', '..ggggcccggggg...', '..ooooocoooooo...'],
          costume,
        )
      }
      break
    case 'QA':
      r(x - 10, top + 4, 20, 2, '#292933')
      for (const u of [-7, 1]) {
        b(x + u, top + 1, 8, 6, '#3ac8aa', ink)
        r(x + u + 2, top + 2, 2, 2, '#e4ffe8')
        r(x + u + 1, top + 5, 5, 1, '#8fffda')
      }
      if (!team && !costumeLook) r(x + 1, top + 18, 2, 3, '#36a479')
      break
    case 'Security Reviewer':
      b(x - 9, top, 17, 6, '#334671')
      r(x - 8, top + 1, 15, 1, '#7e9bad')
      b(x - 7, top + 5, 18, 3, '#25405b')
      r(x + 1, top + 2, 3, 3, '#f6c951')
      r(x - 9, top + 9, 2, 4, '#ffe68f')
      break
    case 'Research':
      stamp(
        x - 10,
        top - 1,
        [
          '....g...........',
          '...gwg....g.....',
          '..ggwgg..gwg....',
          '...gwg..ggwgg...',
          '....g....gwg....',
          '..........g.....',
        ],
        costume,
      )
      if (!team && !costumeLook) {
        r(x - 4, top + 18, 10, 2, '#ff9edb')
        r(x + 1, top + 19, 2, 2, '#ffe575')
      }
  }
  const motif = pins[id % pins.length]
  const pin =
    shade === undefined
      ? ['#7ffaff', '#ffdf61', '#ff83cb', '#98fb85', '#ffc27f'][id % 5]
      : 'hsl(' + ((shade + 140) % 360) + ' 91% 71%)'
  for (let i = 0; i < 25; i++) {
    if (motif[i] === '1') r(x + 5 + (i % 5), top + 1 + Math.floor(i / 5), 1, 1, pin)
  }
}
export function arms(p: Paint, x: number, y: number, agent: Agent, frame: number) {
  const { dark, mid, light, f: tone } = appearance(agent)
  const costume = agent.outfit === 'cosplay' ? cosplayDesign(agent) : undefined
  for (const i of [0, 1]) {
    const ax = x - 7 + i * 11
    const ay = y - (i === frame ? 2 : 0)
    if (agent.outfit === 'team') teamSleeve(p, ax, ay, agent.department)
    else {
      p.box(ax, ay, 7, 5, costume?.cloth ?? dark)
      p.rect(ax + 1, ay + 1, 4, 2, costume?.facing ?? mid)
      p.rect(ax + 1, ay + 1, 3, 1, costume?.accent ?? light)
    }
    p.box(ax + 4, ay + 1, 5, 4, tone)
  }
}
