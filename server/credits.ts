import { crew, member } from '../src/data/crew.ts'
import type { Update } from '../src/types/atlas.ts'

// The model writes the synthesis. Only the dispatcher can identify authors.
function namesAgent(text: string) {
  const names = new RegExp('\\b(?:' + crew.map((a) => a.name).join('|') + ')\\b', 'i')
  const normalized = text.normalize('NFKC').replace(/[\p{Cf}*_]/gu, '')
  return names.test(normalized.replace(/\bpixel[ -]art\b/gi, ''))
}

export function synthesis(text: string) {
  if (!namesAgent(text)) return text
  const sentences = text.split(/(?<=[.!?])\s+|\n+/)
  const safe = sentences
    .filter((s) => !namesAgent(s))
    .join(' ')
    .trim()
  return safe || 'See the recorded submissions below for the team’s results.'
}

export function contributions(events: Update[]) {
  const entries: string[] = []
  for (const event of events) {
    const person = member(event.by)
    if (!person) continue
    if (event.kind === 'file' && event.path) {
      entries.push(person.name + ' · ' + event.text)
    } else if (event.kind === 'work') {
      const excerpt = event.text.replace(/\s+/g, ' ').trim()
      entries.push(
        person.name + ' submitted “' + excerpt.slice(0, 280) + (excerpt.length > 280 ? '…' : '') + '”',
      )
    }
  }
  return entries.length ? '\n\nRecorded contributions\n' + entries.join('\n') : ''
}
