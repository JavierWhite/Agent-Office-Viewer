import { useState } from 'react'
import { nearestPlace, places } from '../engine/timeZones'

// Simplified coastlines in longitude / latitude, with no political borders.
const land = [
  'M-168 65L-166 69 -150 71 -133 69 -117 69 -100 73 -94 68 -88 70 -82 66 -88 63 -95 60 -92 56 -81 52 -76 55 -79 60 -78 63 -69 59 -64 61 -56 52 -61 49 -68 48 -60 45 -69 44 -75 39 -76 35 -81 31 -80 26 -82 25 -84 30 -93 29 -97 27 -97 22 -93 18 -87 21 -89 16 -83 15 -82 10 -78 9 -77 7 -84 9 -90 14 -99 17 -106 22 -111 28 -115 32 -111 24 -115 27 -118 33 -124 40 -125 48 -132 54 -142 60 -151 59 -165 54 -157 59 -166 62Z',
  'M-126 73L-116 77 -105 76 -101 71 -112 70Z M-98 77L-84 83 -61 82 -77 76 -88 74Z M-80 74L-66 72 -61 65 -68 63 -76 68Z M-58 51L-53 47 -58 47Z M-73 79L-61 82 -28 83 -12 79 -21 74 -24 69 -42 60 -49 63 -53 69 -59 75Z M-25 65L-19 67 -13 65 -17 63Z',
  'M-77 8L-71 12 -63 10 -59 8 -51 4 -49 0 -36 -5 -35 -9 -39 -15 -40 -22 -48 -26 -53 -33 -58 -36 -62 -40 -65 -48 -68 -53 -65 -55 -73 -54 -75 -45 -72 -38 -71 -26 -70 -18 -77 -12 -81 -5 -80 0Z M-85 23L-78 22 -74 20 -79 20Z M-74 19L-69 19 -70 18 -74 18Z',
  'M-17 15L-16 22 -10 29 -6 36 4 37 11 37 10 33 16 31 22 33 25 31 33 31 36 23 43 12 51 12 48 5 42 -1 40 -9 40 -15 35 -19 33 -26 27 -33 19 -35 15 -28 12 -18 13 -10 9 -2 9 4 1 5 -8 4 -14 10Z M44 -16L50 -12 49 -19 45 -26 43 -23Z',
  'M-9 36L-9 44 -1 43 -5 49 2 51 9 54 9 58 12 56 17 55 24 59 29 60 22 60 22 65 16 60 13 56 5 59 7 63 18 69 29 71 41 66 34 64 41 64 49 68 61 69 69 73 72 66 76 72 98 77 111 74 113 71 130 73 141 72 150 70 159 69 169 70 180 67 180 63 170 60 162 57 156 51 157 58 163 62 151 59 141 59 136 54 142 49 135 43 128 40 129 35 125 38 123 40 119 38 122 31 119 25 113 22 107 21 109 12 105 9 100 14 104 1 100 5 97 16 91 22 87 21 80 14 78 8 74 13 69 23 62 25 56 27 49 30 55 23 57 25 60 22 53 16 44 12 39 21 34 29 36 36 29 36 26 38 29 42 34 44 37 47 29 46 24 41 23 36 19 41 14 45 18 40 16 38 12 42 8 44 3 43 0 38Z',
  'M-6 50L-4 54 -6 58 -3 59 1 53 1 51Z M-10 52L-9 55 -6 55 -6 52Z M44 46L48 47 51 44 53 37 49 37Z M131 33L137 36 141 41 140 35 134 33Z M140 42L145 45 145 42Z M120 22L122 25 121 21Z M80 6L81 10 82 7Z M120 18L123 15 124 11 126 7 123 6 121 12Z',
  'M95 6L101 3 106 -6 102 -4Z M105 -6L115 -8 114 -9 106 -8Z M109 2L117 7 119 1 115 -4 109 -3Z M120 0L125 2 121 -2 124 -5 120 -5Z M131 -1L141 -3 151 -10 141 -8Z M113 -22L121 -18 124 -15 130 -12 136 -13 140 -17 143 -10 146 -18 153 -26 151 -34 146 -39 138 -35 131 -31 123 -34 115 -34Z M144 -41L149 -41 147 -44Z M173 -35L178 -38 175 -41Z M173 -41L168 -47 166 -46Z',
]
type Place = typeof places[number]

export function WorldMap({ active, choose }: { active?: Place; choose: (p: Place) => void }) {
  const [zoom, setZoom] = useState(1)
  const [hover, preview] = useState<Place>()
  const width = 360 / zoom, height = 178 / zoom
  const west = Math.max(-180, Math.min(180 - width, (active?.lon ?? 0) - width / 2))
  const north = Math.min(86, Math.max(height - 92, (active?.lat ?? 0) + height / 2))
  function pick(e: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    return nearestPlace(west + width * (e.clientX - box.left) / box.width,
      north - height * (e.clientY - box.top) / box.height)
  }
  return (
    <div className="zone-map">
      <svg viewBox={[west, -north, width, height].join(' ')} preserveAspectRatio="none"
        role="img" aria-label="World map. Pick a point to preview the nearest time-zone city, or search below."
        onClick={e => { choose(pick(e)); preview(undefined) }}
        onPointerMove={e => { if (e.pointerType === 'mouse') preview(pick(e)) }}
        onPointerLeave={() => preview(undefined)}>
        <g transform="scale(1,-1)">
          {land.map((d, i) => <path key={i} d={d} fill="#38607d" stroke="#648ea5" strokeWidth=".38" />)}
          {Array.from({ length: 23 }, (_, i) =>
            <path key={i} d={'M' + ((i - 11) * 15) + ' -90v180'} stroke="#b6d9ff" strokeOpacity=".14" strokeWidth=".45" />)}
          <path d="M-180 0h360" stroke="#b6d9ff" strokeOpacity=".3" strokeWidth=".4" strokeDasharray="2 2" />
          {places.map(p => <circle key={p.zone} cx={p.lon} cy={p.lat} r={.92 / zoom} fill="#a6eee0" />)}
          {[active, hover].map((p, i) => p && <circle key={i} cx={p.lon} cy={p.lat} r={3.2 / zoom}
            fill={i ? 'white' : '#ffd266'} stroke="#121d31" strokeWidth={1 / zoom} />)}
        </g>
      </svg>
      <span>{hover?.city ?? active?.city ?? 'UTC'}</span>
      <div>
        <button type="button" aria-label="Zoom out on map" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}>−</button>
        <button type="button" aria-label="Zoom in on map" disabled={zoom === 16} onClick={() => setZoom(zoom * 2)}>+</button>
      </div>
    </div>
  )
}
