export const ink = '#332833'
export const paper = '#fffae8'
export type Paint = ReturnType<typeof painter>
export function painter(ctx: CanvasRenderingContext2D) {
  ctx.imageSmoothingEnabled = false
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function box(x: number, y: number, w: number, h: number, color: string, border = ink) {
    rect(x, y, w, h, border)
    rect(x + 1, y + 1, w - 2, h - 2, color)
  }
  function stamp(x: number, y: number, rows: string[], palette: Record<string, string>) {
    for (const [i, line] of rows.entries()) {
      for (let j = 0; j < line.length; j++) {
        const color = palette[line[j]]
        if (color) rect(x + j, y + i, 1, 1, color)
      }
    }
  }
  function text(x: number, y: number, label: string, color = ink) {
    for (const letter of label) {
      const glyph = font[letter] ?? font['?']
      for (let i = 0; i < 7; i++) {
        for (let j = 0; j < 5; j++) if ((glyph[i] >> (4 - j)) & 1) rect(x + j, y + i, 1, 1, color)
      }
      x += advance(letter)
    }
  }
  return { ctx, rect, box, stamp, text }
}
function advance(c: string) {
  return 'il:! '.includes(c) ? 3 : 'Irtf1.'.includes(c) ? 4 : 'mwMWQ'.includes(c) ? 6 : 5
}
export function width(label: string) {
  return Array.from(label).reduce((n, c) => n + advance(c), 0) - 1
}
// Rows encode five pixels each, high bit first.
const font: Record<string, number[]> = {
  A: [12, 18, 18, 30, 18, 18, 18],
  B: [28, 18, 18, 28, 18, 18, 28],
  C: [14, 16, 16, 16, 16, 16, 14],
  D: [28, 18, 18, 18, 18, 18, 28],
  E: [30, 16, 16, 28, 16, 16, 30],
  F: [30, 16, 16, 28, 16, 16, 16],
  G: [14, 16, 16, 22, 18, 18, 14],
  H: [18, 18, 18, 30, 18, 18, 18],
  I: [28, 8, 8, 8, 8, 8, 28],
  J: [14, 2, 2, 2, 2, 18, 12],
  K: [18, 18, 20, 24, 20, 18, 18],
  L: [16, 16, 16, 16, 16, 16, 30],
  M: [17, 27, 21, 21, 17, 17, 17],
  N: [18, 26, 26, 22, 22, 18, 18],
  O: [12, 18, 18, 18, 18, 18, 12],
  P: [28, 18, 18, 28, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [28, 18, 18, 28, 20, 18, 18],
  S: [14, 16, 16, 12, 2, 2, 28],
  T: [30, 4, 4, 4, 4, 4, 4],
  U: [18, 18, 18, 18, 18, 18, 12],
  V: [18, 18, 18, 18, 18, 12, 12],
  W: [17, 17, 17, 21, 21, 21, 10],
  X: [18, 18, 18, 12, 18, 18, 18],
  Y: [18, 18, 18, 12, 4, 4, 4],
  Z: [30, 2, 2, 4, 8, 16, 30],
  a: [0, 0, 28, 2, 14, 18, 14],
  b: [16, 16, 28, 18, 18, 18, 28],
  c: [0, 0, 14, 16, 16, 16, 14],
  d: [2, 2, 14, 18, 18, 18, 14],
  e: [0, 0, 12, 18, 30, 16, 14],
  f: [12, 16, 16, 28, 16, 16, 16],
  g: [0, 0, 14, 18, 14, 2, 28],
  h: [16, 16, 28, 18, 18, 18, 18],
  i: [16, 0, 16, 16, 16, 16, 16],
  j: [4, 0, 4, 4, 4, 4, 24],
  k: [16, 16, 18, 20, 24, 20, 18],
  l: [16, 16, 16, 16, 16, 16, 16],
  m: [0, 0, 26, 21, 21, 21, 21],
  n: [0, 0, 28, 18, 18, 18, 18],
  o: [0, 0, 12, 18, 18, 18, 12],
  p: [0, 0, 28, 18, 28, 16, 16],
  q: [0, 0, 14, 18, 14, 2, 2],
  r: [0, 0, 20, 24, 16, 16, 16],
  s: [0, 0, 14, 16, 12, 2, 28],
  t: [8, 8, 28, 8, 8, 8, 4],
  u: [0, 0, 18, 18, 18, 18, 14],
  v: [0, 0, 18, 18, 18, 18, 12],
  w: [0, 0, 17, 17, 21, 21, 10],
  x: [0, 0, 18, 18, 12, 18, 18],
  y: [0, 0, 18, 18, 14, 2, 28],
  z: [0, 0, 30, 2, 12, 16, 30],
  '0': [12, 18, 22, 22, 26, 18, 12],
  '1': [8, 24, 8, 8, 8, 8, 28],
  '2': [28, 2, 2, 12, 16, 16, 30],
  '3': [28, 2, 2, 12, 2, 2, 28],
  '4': [4, 12, 20, 20, 30, 4, 4],
  '5': [30, 16, 28, 2, 2, 18, 12],
  '6': [12, 16, 16, 28, 18, 18, 12],
  '7': [30, 2, 4, 4, 8, 8, 8],
  '8': [12, 18, 18, 12, 18, 18, 12],
  '9': [12, 18, 18, 14, 2, 2, 12],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '-': [0, 0, 0, 30, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 24, 24],
  '/': [1, 1, 2, 4, 8, 16, 16],
  '?': [12, 18, 2, 4, 4, 0, 4],
  '!': [16, 16, 16, 16, 16, 0, 16],
}
export function randomSequence(seed: number) {
  return (max: number) => {
    seed = (seed * 16807) % 2147483647
    return seed % max
  }
}
