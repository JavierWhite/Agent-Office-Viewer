import uniforms from '../data/uniforms.json' with { type: 'json' }
import { departments, type Department } from '../types/agent.ts'
import { ink, type Paint } from './pixels.ts'

// Keep shoulder and collar details in the first two rows so they still read
// behind the keyboard. Sleeves follow the existing hand animation separately.
const patterns: Record<Department, { detail: string; coat: string[]; cuff: string[] }> = {
  Dev: {
    detail: '#ff69c7',
    coat: [
      'faacfaakafcaaf',
      'affccfaafccffa',
      'cfccccafccccfc',
      'cctaaaafcctatt',
      'cfccccafccccfc',
      'cafffcafcaaafc',
      'cfcccckfccccfc',
    ],
    cuff: ['aac', 'cfa', 'cta'],
  },
  Management: {
    detail: '#ed3549',
    coat: [
      'waaacffcctaaaw',
      'afafccccftfafa',
      'cccacccftaaccc',
      'ccccccftcccccc',
      'cccacftccacccc',
      'ccccftcccccccc',
      'cccatccccacccc',
    ],
    cuff: ['waa', 'faf', 'aca'],
  },
  Art: {
    detail: '#42f0eb',
    coat: [
      'ffaffccffffaff',
      'affaffaaffaffa',
      'ffaffattaffaff',
      'cffaffaaffaffc',
      'ccffafccfaffcc',
      'cccffaccaffccc',
      'cccfffaafffccc',
    ],
    cuff: ['ffa', 'fac', 'acc'],
  },
  QA: {
    detail: '#76e694',
    coat: [
      'ctfaccttccaftc',
      'ccfaccccccafcc',
      'ccaffffffffacc',
      'ccfftafttfffcc',
      'ccffftatffffcc',
      'ccffffafffffcc',
      'ccffffffffffcc',
    ],
    cuff: ['ctc', 'aaa', 'ffc'],
  },
  'Security Reviewer': {
    detail: '#66e2dd',
    coat: [
      'aaafffccfffaaa',
      'fcaafaccafaacf',
      'cffcaaftaacffc',
      'ccaaafatfaaacc',
      'ccccaacaaacccc',
      'cccacftcffaccc',
      'cccccffcfccccc',
    ],
    cuff: ['aca', 'fcc', 'aaa'],
  },
  Research: {
    detail: '#39b7bf',
    coat: [
      'cccffaaaaffccc',
      'ccfccaaaaccfcc',
      'cccfccaaccfccc',
      'ctcffcaafcaaac',
      'cfffcfaafctwwc',
      'cfcccfaafcaafc',
      'cfffcfaafccccc',
    ],
    cuff: ['ccc', 'faf', 'ccc'],
  },
}

// Use the same cloth, facing and accent as the full-size garments. The last
// color adds a tiny detail, such as a jewel, new leaf, ID or circuit light.
const palettes = Object.fromEntries(
  departments.map((team) => {
    const { cloth: c, facing: f, accent: a } = uniforms[team]
    return [team, { c, f, a, k: ink, w: '#fff9db', t: patterns[team].detail }]
  }),
)

export function teamCoat(p: Paint, x: number, y: number, team: Department) {
  const colors = palettes[team]
  p.box(x - 7, y + 17, 16, 9, colors.c)
  p.stamp(x - 6, y + 18, patterns[team].coat, colors)
}

export function teamSleeve(p: Paint, x: number, y: number, team: Department) {
  const colors = palettes[team]
  p.box(x, y, 7, 5, colors.c)
  p.stamp(x + 1, y + 1, patterns[team].cuff, colors)
}
