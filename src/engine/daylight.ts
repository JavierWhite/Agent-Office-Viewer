import { sunPath } from './sunlight.ts'
// Clock time in the selected IANA zone, independent of the dashboard theme.
// This is an illustrated schedule. No location permissions or solar API needed.
export function localMinute(date: Date, zone = '') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone || undefined, hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date)
  return Number(parts.find(p => p.type === 'hour')!.value) * 60 + Number(parts.find(p => p.type === 'minute')!.value)
}

export function tint(a: string, b: string, ratio: number) {
  const channel = (s: string, i: number) => parseInt(s.slice(i, i + 2), 16)
  return '#' + [1, 3, 5].map(i =>
    Math.round(channel(a, i) * (1 - ratio) + channel(b, i) * ratio).toString(16).padStart(2, '0'),
  ).join('')
}

export function daylight(minute: number) {
  const hour = minute / 60
  const phase = hour < 5 || hour >= 20 ? 'Night' : hour < 8 ? 'Dawn' : hour < 17 ? 'Day' : 'Dusk'
  const daylight = Math.max(0, Math.min(1, (hour - 5) / 3, (20 - hour) / 3))
  const warm = Math.sin(Math.PI * daylight)
  const night = hour < 6.5 || hour >= 18.5
  const arc = ((hour + 17.5) % 12) / 12
  const altitude = Math.sin(arc * Math.PI)
  const blend = (low: string, high: string, twilight: string) =>
    tint(tint(low, high, daylight), twilight, warm)
  return {
    phase, night, arc, altitude, warm, brightness: daylight, sun: sunPath(minute),
    zenith: blend('#121631', '#71b2e2', hour < 12 ? '#696bb0' : '#544677'),
    horizon: blend('#534b87', '#e0f4ff', hour < 12 ? '#ffbc95' : '#ff9475'),
    key: blend('#ffddb7', '#fff2df', '#ffc48f'),
    sky: blend('#a1b6ff', '#fff8fb', '#fbd3db'),
  }
}
export type Daylight = ReturnType<typeof daylight>
