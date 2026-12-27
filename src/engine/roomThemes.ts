import { desksPerRoom, type Room } from './layout.ts'

// Expansion order within a department is independent of which wing or floor it occupies.
const labs = [
  { kind: 'cyberpunk', title: 'Cyberpunk' },
  { kind: 'robotics', title: 'Robotics Lab' },
  { kind: 'game', title: 'Game Dev Lab' },
] as const

export function roomTheme({ team, offset }: Pick<Room, 'team' | 'offset'>) {
  const index = Math.floor(offset / desksPerRoom)
  const number = index ? ' ' + (index + 1) : ''
  if (team === 'Dev') {
    const lab = labs[index % labs.length]
    return { kind: lab.kind, label: team + number + ' / ' + lab.title, variation: Math.floor(index / labs.length) }
  }
  if (team === 'Security Reviewer')
    return { kind: 'command' as const, label: 'Security' + number + ' / Cyber Command', variation: index }
  return { kind: team, label: team + number, variation: index }
}
export type RoomTheme = ReturnType<typeof roomTheme>
