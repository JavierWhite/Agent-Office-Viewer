// QA only. The caller must already have verified the requester, an actual
// affirmative lead reply, and the order of the retry and submission.
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\p{Cf}/gu, '')

export function hasDecisionDenial(text: string): boolean {
  // Exempt only a wait for an *additional* approval. Do not whitelist the
  // whole sentence, "without approval", or a wait for the first approval.
  const remaining = normalize(text).replace(
    /\bwithout[ \t]+(?:awaiting|waiting[ \t]+for)[ \t]+(?:further|additional)[ \t]+approval\b/g, ' ')
  return /\b(?:avoid|skip|replace|reject|remove|exclude|outstanding|instead|bypass|disregard)\b|\b(?:change|switch|revert)\s+(?:it|back)\s+to\b/.test(remaining) ||
    /\b(?:if|unless|once|when|until)\b[^.!?;\n]{0,60}\b(?:approves?|approved|approval|confirms?|confirmed)\b/.test(remaining) ||
    /\b(?:not|never|no|unconfirmed|pending|unapproved|denied|rejected|missing|blocked|awaiting|without|cannot|can['’]t)\b/.test(remaining) ||
    /\b(?:unresolved|declined|revoked|unauthorized|wait(?:ing|s)?|await(?:s)?|don['’]t|isn['’]t|hasn['’]t)\b/.test(remaining) ||
    /\bapproval (?:is )?(?:required|needed|absent)\b|\b(?:needs?|requires?|lacks?) (?:further |additional )?approval\b/.test(remaining)
}

const words = (text: string) => (normalize(text).match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')

export function acceptsWorkerDecision(text: string, item: string, choice: string): boolean {
  if (hasDecisionDenial(text) || /\b(?:ready|wait|blocked)\s*:|\[(?:request|redacted)\]|\?/i.test(text)) return false
  // The two labels contain only letters, numbers and spaces. A bounded
  // connector lets the item precede or follow the choice, but does not join
  // arbitrary objects, e.g. "amber header beside the ticket".
  const target = words(item), selected = words(choice)
  if (!target || !selected || target === selected) return false
  const link = '(?:(?:the|a|an|approved|chosen|selected|final|as|in|to|for|is|are|uses?|shows?|displays?|renders?|appears?|matches?|remains?|stays?|set|colou?r|fill|shade|size) ){0,6}'
  // A label, icon or surrounding surface can have its own color.
  const otherProperty = '(?! (?:text|label|icon|border|background|outline|caption|header)s?(?: |$))'
  const pair = new RegExp('(?:^| )(?:' + selected + ' ' + link + target + 's?|' +
    target + 's? ' + link + selected + ')(?= |$)' + otherProperty)
  return text.split(/[.!?;,\n]/).some(clause => pair.test(words(clause)))
}
