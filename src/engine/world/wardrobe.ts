import type { Outfit, Wardrobe } from '../../types/agent.ts'

// Comparison-only styling. Never change the resident's saved office preference.
export function portraitLook(id: string) {
  const slug = id.replace(/^office:/, '')
  const outfit = slug === 'atlas' ? 'team' : slug === 'luna' ? 'summer' : 'suit'
  const turns: Record<string, number> = {
    nova: 14, iris: -18, pip: -14, aegis: 15, ruby: -12, lyra: 9, vega: -12,
    pixel: 8, dash: -6, echo: 7, fern: 8, orion: 14, cosmo: -9, tide: -11,
  }
  return { outfit, degrees: turns[slug] ?? 0 } as const
}

// The design briefs describe the Team uniform only. The studio plate
// shares the dress file suffix, but the two garments have different names.
export function reviewLook(outfit: Outfit | undefined, uniform: string, costume?: string) {
  switch (outfit) {
    case 'suit': return 'Portrait suit'
    case 'cosplay': return costume ?? 'Cosplay'
    case 'dress': return 'Dress'
    case 'studio': return 'Studio'
    case 'summer': return 'Hibiscus summer set'
    default: return uniform
  }
}

// Team, Summer and Cosplay have authored colors, including shared garments.
export function allowsSwatches(outfit?: Outfit) {
  return outfit !== 'team' && outfit !== 'cosplay' && outfit !== 'summer'
}

export function sameWardrobe(a: Wardrobe | undefined, b: Wardrobe) {
  return a?.outfit === b.outfit && a?.colorway === b.colorway && a?.beard === b.beard
}

// Cloth, silk and metal.
export const colorways = {
  ocean: ['#174461', '#358fa4', '#addfee'],
  wine: ['#722d4b', '#af536c', '#ffcf92'],
  forest: ['#185046', '#488869', '#f2d490'],
  sand: ['#af8768', '#784b42', '#ffe6b4'],
} as const
