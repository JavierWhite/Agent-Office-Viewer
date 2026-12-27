import { useLayoutEffect, useRef } from 'react'
import { ink, painter } from '../engine/pixels'

export function Brand() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const p = painter(canvas.current!.getContext('2d')!)
    p.stamp(
      0,
      0,
      [
        '......####..........',
        '......#oo#..........',
        '......####..........',
        '.......##...........',
        '...##############...',
        '..#YYYYYYYYYYYYYY#..',
        '.#YWWWWWWWWWWWWYYO#.',
        '.#Y#############YO#.',
        '##Y#bbbbbbbbbbb#YO##',
        '#OY#bbWWbbbWWbb#YOO#',
        '#OY#bbWWbbbWWbb#YOO#',
        '#OY#bbWWbbbWWbb#YOO#',
        '##Y#bbbbbbbbbbb#YO##',
        '.#Y#############YO#.',
        '.#YYYooYYYYYYooYYO#.',
        '..#OOOOOOOOOOOOOO#..',
        '...##############...',
        '....#OO#....#OO#....',
        '....####....####....',
      ],
      { '#': ink, o: '#fd7344', O: '#ed992f', Y: '#ffdc50', W: '#fffce0', b: '#393340' },
    )
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (icon) icon.href = canvas.current!.toDataURL()
  }, [])
  return (
    <h1 className="display flex items-center gap-[11px]">
      <canvas ref={canvas} width="20" height="19" aria-hidden="true" />
      Agent Office
    </h1>
  )
}
