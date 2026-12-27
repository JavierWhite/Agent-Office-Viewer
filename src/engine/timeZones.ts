import { zoneCities } from '../data/zoneCities.ts'

export function validZone(zone: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const countries = new Intl.DisplayNames(['en'], { type: 'region' })
export const places = zoneCities.filter(([zone]) => validZone(zone)).map(([zone, code, lat, lon]) => ({
  zone, country: countries.of(code) ?? code, lat, lon,
  city: zone.split('/').pop()!.replaceAll('_', ' '),
}))
// Accept aliases returned by older versions of ICU, e.g. Asia/Calcutta.
export function locationOf(zone: string) {
  const exact = places.find(p => p.zone === zone)
  if (exact || zone === 'UTC') return exact
  return places.find(p => new Intl.DateTimeFormat('en', { timeZone: p.zone }).resolvedOptions().timeZone === zone)
}

export function nearestPlace(lon: number, lat: number) {
  const weight = Math.cos(lat * Math.PI / 180)
  let closest = places[0], distance = Infinity
  for (const p of places) {
    const dx = Math.abs(lon - p.lon)
    const d = (Math.min(dx, 360 - dx) * weight) ** 2 + (lat - p.lat) ** 2
    if (d < distance) {
      distance = d
      closest = p
    }
  }
  return closest
}

export function findPlaces(query: string) {
  const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('_', ' ')
  const key = normalize(query.trim())
  if (!key) return []
  const matches = places.filter(p => normalize(p.zone + ' ' + p.country).includes(key))
  matches.sort((a, b) => Number(normalize(b.city).startsWith(key)) - Number(normalize(a.city).startsWith(key)))
  return matches
}
