import { publicText } from './publicText.ts'

// The shared brief can contain scripts for multiple speakers. Keep the
// author's exact template for their turn only. Planning, free-form directions,
// and anonymous examples stay intact. This never supplies an answer.
export function speakerTask(task: string, speaker: string, members: { name: string }[]) {
  const names = members.map(m => m.name.toLowerCase()).sort((a, b) => b.length - a.length)
  return task.replace(
    /\b(?:(?:must|should|will|can)\s+)?(?:reply|respond|say|send|return|write|output)(?:\s+(?:exactly|with|only|verbatim)){0,3}[:\s]+["“`](?:BLOCKED|READY|WAIT):[^"”`\r\n]*["”`]/giu,
    (script, offset: number) => {
      const prefix = task.slice(0, offset).trimEnd().toLowerCase()
      const author = names.find(name => prefix.endsWith(name) &&
        !/[\p{L}\p{N}_-]/u.test(prefix.at(-name.length - 1) ?? ''))
      return author && author !== speaker.toLowerCase() ? 'has a separate scripted handoff.' : script
    },
  )
}

// Treat a status as a decision only when the lead actually supplied it.
// Formatting around a single line is common. A quote inside prose, an empty
// payload, or two contradictory answers must never unlock the worker.
export function leadReply(raw: string, task: string) {
  const text = publicText(raw, task).trim()
    .replace(/^```(?:text|plaintext)?\s*\n([^`]+)\n```$/i, '$1').trim()
    .replace(/^(["“`])(.+)(["”`])$/, '$2')
    .replace(/^\*\*(READY|WAIT)(:?)\*\*/i, '$1$2')
  const match = /^(READY|WAIT):[ \t]*(\S[^\r\n]*)$/i.exec(text)
  if (!match || text.length > 600 || !/[\p{L}\p{N}]/u.test(match[2]) ||
      /\b(?:READY|WAIT|BLOCKED)\b[^\p{L}\p{N}]*:|\[(?:request|redacted)\]/iu.test(match[2])) return
  return { ready: match[1].toUpperCase() === 'READY', text: match[1].toUpperCase() + ': ' + match[2] }
}

export function unusable(text: string) {
  // The READY / WAIT protocol belongs to the lead. Repeating the lead's
  // line is not a contribution, even when wrapped in Markdown or quotes.
  return !text || /^\[(?:redacted|request)\]$/.test(text) ||
    /^[\s"“’'`*_>•-]*(?:READY|WAIT)[*`_]*\s*:/i.test(text)
}

export function isBlocked(text: string) {
  return /(?:^|[.!?]\s+|\n)\s*(?:[-*•]\s+)?["“`*_\s]*BLOCKED\b/i.test(text)
}

// Wake a deferred turn only for explicitly named contributors. A vague WAIT
// keeps the full-context pass at the end instead of guessing the dependency.
export function waitingFor(feedback: string, workers: { name: string; id: string }[]) {
  const names = /^WAIT:\s*([^—:\n]+?)\s*(?:—|:)/i.exec(feedback)?.[1]?.split(/,\s*/)
  if (!names?.length) return []
  const ids: string[] = []
  for (const name of names) {
    const matches = workers.filter(w => w.name.toLowerCase() === name.trim().toLowerCase())
    if (matches.length !== 1) return []
    ids.push(matches[0].id)
  }
  return ids
}
