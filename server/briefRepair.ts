import { compactCheck, preservesCheck, wordCount } from './swarmFormat.ts'

const action = /^(?:assess|audit|analyze|analyse|check|compare|confirm|design|evaluate|examine|identify|inspect|measure|propose|review|test|validate|verify)\s/i
const verbs = new Map([
  ['assessment', 'Assess'], ['audit', 'Audit'], ['check', 'Check'], ['evaluation', 'Evaluate'],
  ['examination', 'Examine'], ['inspection', 'Inspect'], ['review', 'Review'], ['test', 'Test'],
  ['validation', 'Validate'], ['verification', 'Verify'],
])

// Only remove conventional framing around a complete action. Preserve modal
// verbs, quantities, named entities and every clause of the assignment.
function directAction(text: string) {
  const bare = text.replace(/^(?:[Pp]lease |[Yy]our (?:task|assignment) is to )/, '')
  const noun = /^(?:[Cc]onduct|[Pp]erform|[Cc]arry out) an? ([a-z]+) of (.+)$/.exec(bare)
  if (noun) {
    const verb = verbs.get(noun[1])
    if (verb) return verb + ' ' + noun[2]
  }
  if (bare !== text && action.test(bare)) return bare[0].toUpperCase() + bare.slice(1)
  return text
}

// Return a complete, validated brief or leave the original for the planner.
// Never slice a sentence or report partial progress as a successful edit.
export function compactBrief(text: string, cap: number, requiredTopic?: string): string {
  if (!Number.isSafeInteger(cap) || cap < 1 || wordCount(text) <= cap ||
      /[\r\n"'“”‘’\x60{}[\]<>\\]|:\/\/|\b(?:blocked|ready|wait)\s*:/i.test(text)) return text
  const topic = requiredTopic?.toLowerCase()
  const retainsTopic = (candidate: string) => !topic || candidate.toLowerCase().includes(topic)
  if (!retainsTopic(text)) return text
  const fits = (candidate: string) => {
    const result = compactCheck(candidate, cap)
    if (wordCount(result) <= cap && retainsTopic(result) && preservesCheck(text, result)) return result
  }
  const notation = fits(text)
  if (notation) return notation
  const direct = directAction(text)
  if (!action.test(direct)) return text
  if (direct !== text) {
    const shorter = fits(direct)
    if (shorter) return shorter
  }
  // Omit only as many articles as needed. Leave any qualifying clause
  // and the capitalization of titles and proper names alone.
  const [phrase] = direct.split(/[,;:!?]|\.\s|\b(?:if|unless|when|while|before|during|after|until|without)\b/i, 1)
  let excess = wordCount(direct) - cap
  const concise = phrase.replace(/(^\w+|\b(?:of|for|on|in|against|between|from|and|across|with)) the (?=\p{Ll})/gu,
    (full, prefix: string) => excess-- > 0 ? prefix + ' ' : full)
  return fits(concise + direct.slice(phrase.length)) ?? text
}
