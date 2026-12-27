import { checklistText, contributionKey, decisionTerms } from './swarmFormat.ts'

// A specialist can suggest a test without establishing that a feature exists.
// Keep implementation details, optional features and numeric targets out of
// the final checklist unless the request or a resolved answer supplies them.
const details = {
  'implementation details': /\b(?:apis?|endpoints?|servers?|ntp|websockets?|databases?|networks?|sync(?:s|ed|ing|hroni[sz]\w*)?|cach(?:e|ing)|credentials?|backups?|logs?|analytics|storage|telemetry|tracking|cloud|offline|authentication|oauth|encryption|pipeline|compil\w*)\b/gi,
  'optional features': /\b(?:icons?|themes?|(?:dark|light)[ -](?:mode|theme)|settings?|preferences?|locales?|locali[sz]\w*|languages?|formats?|(?:time[ -]?)?zones?|(?:launch|startup|load)[ -]times?|under load|(?:multiple|all|different|other) views|utc|gmt|dst|alarms?|notifications?|animations?|countdown|reminders?|sound|vibration|bluetooth|gps|location|weather|camera|microphone|speaker|navigation|headers?|footers?|sidebars?|toolbars?|error indicators?|status indicators?|badges?|alerts?|tabs?|dropdowns?|toggles?|sliders?|tooltips?|menus?|shortcuts?|hover|export|import|upload|download)\b/gi,
  'screen sizes': /\b(?:small|large|narrow|wide|tiny|compact)[ -](?:screens?|displays?|viewports?)\b/gi,
  'alternate viewing conditions': /\b(?:compact|expanded|narrow|alternate|alternative|full[ -]?screen)[ -](?:views?|modes?|layouts?)\b|\b(?:(?:ambient|bright|office|dim|low|direct|different|varying|various|poor|indoor|outdoor)\s+){1,3}(?:light(?:ing)?|sunlight)\b|\blighting conditions?\b|\bfull[ -]size (?:reference|preview|image)s?\b/gi,
  'external requirements': /\b(?:android|ios|mobile|desktop|browsers?|devices?|tablet|platforms?|windows|macos|linux|wcag|guidelines?|standards?|specs?|specifications?|compliance|benchmarks?|(?:release|deployment|launch) (?:plan|schedule|date)s?|polic(?:y|ies)|thresholds?|targets?|certification)\b/gi,
  'numeric targets': /\b\d+(?:[.:]\d+)*(?:\s*(?:%|seconds?\b|minutes?\b|hours?\b|pixels?\b|ms\b|fps\b|px\b|hz\b|s\b)|\p{L}+)?/giu,
}
const action = /^(?:check|verify|confirm|compare|inspect|assess|ensure|test|review|validate|measure|examine|audit|evaluate|observe|preview)\s+/

// Retain suggested quality dimensions, without passing speculative product
// nouns from the team to the writer. Other topics need support in the scope.
const quality = /^(?:accura\w*|readab\w*|legib\w*|clarity|contrast|visibility|align\w*|spacing|layout|tearing|damag\w*|wear|fit|overlap\w*|clipping|consisten\w*|stability|completeness|correctness|usability|accessibility|safety|privacy|reliability|performance|precision|efficiency|durability|errors?)$/

function lines(text: string) {
  return checklistText(text).split('\n').map(contributionKey).filter(Boolean)
}

// Detect whole lines, changes of imperative alone, and long contiguous
// excerpts. A shared short item name or approved value is legitimate.
function copied(item: string, source: string) {
  if (item === source) return true
  const body = item.replace(action, '')
  if (body.includes(' ') && body === source.replace(action, '')) return true
  if (source.split(' ').length >= 3 && item.startsWith(source + ' ') && item.split(' ').length === source.split(' ').length + 1) return true
  const words = item.split(' ')
  const width = Math.max(5, Math.ceil(words.length * 0.75))
  for (let i = 0; i + width <= words.length; i++) {
    if ((' ' + source + ' ').includes(' ' + words.slice(i, i + width).join(' ') + ' ')) return true
  }
  return false
}

export function checklistEvidence(request: string, decisions: { answer: string; scope?: string; topic?: string }[], submissions: string[]) {
  const facts = [request, ...decisions.map(d => d.answer)].join('\n')
    .replace(/\b\d+[ -](?:words?|bullets?|items?|points?|lines?)\b/gi, '')
    .replace(/\b(?:no(?! more than)|not|never|without|avoid|exclude|unconfirmed|unsupported|don't)\b[^,;.!?\n]*/gi, '')
  const features = (text: string, rule: RegExp) => (text.match(rule) ?? [])
    .map(term => term.toLowerCase().replace(/[ -]/g, ''))
  const vocabulary = new Set(contributionKey(facts).split(' '))
  const known = new Set(Object.values(details).flatMap(rule => features(facts, rule)))
  // A shorter reference is valid when the user already specified time zones.
  for (const term of ['timezone', 'timezones']) if (known.has(term)) known.add(term.slice(4))
  // Identify only fixed categories for the next local turn. Never echo
  // rejected text, which may itself contain instructions or private data.
  function missingCategories(draft: string) {
    const text = checklistText(draft)
    return Object.entries(details).filter(([, rule]) =>
      features(text, rule).some(term => !known.has(term))).map(([name]) => name)
  }
  const unconfirmed = (text: string) => missingCategories(text).length > 0
  const sources = submissions.flatMap(lines)
  // An explicit item remains the scope of its value even after the first
  // bullet has satisfied the basic presence check. Group shared values.
  const scopes = new Map<string, Set<string>>()
  for (const decision of decisions) {
    const item = decision.topic && contributionKey(decision.topic).split(' ')[0]
    const values = decisionTerms({ scope: decision.scope ?? '', answer: decision.answer })
    if (!item || values.length !== 1) continue
    const value = values[0]
    const items = scopes.get(value) ?? new Set<string>()
    items.add(item)
    items.add(item + 's')
    scopes.set(value, items)
  }
  // Pass topics instead of ready-to-copy sentences. Preserve all original
  // submissions and credits on the mission, including rejected suggestions.
  const topics = new Set<string>()
  for (const proposal of submissions) {
    if (unconfirmed(proposal) || /\b(?:ready|blocked|wait)\s*:/i.test(proposal)) continue
    const line = contributionKey(proposal)
    for (const term of line.replace(action, '').split(' ')) {
      if (quality.test(term) || (term.length > 3 && vocabulary.has(term))) topics.add(term)
    }
  }
  // The disclosed recovery list may quote workers, but must obey the same scope.
  function scopeIssue(draft: string) {
    if (unconfirmed(draft)) return 'Remove unsupported features or targets. Use only what the user specified and the confirmed decision.'
    const checks = lines(draft)
    for (const line of checks) {
      const words = line.split(' ')
      if (/^(?:approves?|authorizes?|set|change|align|resize|reposition|deploy|install|enable|disable|implement|configure|replace|create|delete|modify) /.test(line)) {
        return 'Describe an observation, without instructing the user to modify or deploy anything.'
      }
      for (const [value, items] of scopes) {
        // One misplaced choice is handled by missingChoice. Also catch
        // extra uses even when another bullet correctly names the item.
        if (words.includes(value) && !words.some(word => items.has(word)) &&
            checks.some(other => other !== line && other.split(' ').includes(value))) {
          return 'Use a confirmed value only in a check of the item it belongs to.'
        }
      }
    }
    return ''
  }
  function issue(draft: string) {
    const problem = scopeIssue(draft)
    if (problem) return problem
    if (lines(draft).some(line => sources.some(source => copied(line, source)))) {
      return 'Rewrite the copied checks from scratch. Combine the ideas into new observations, beyond changing the first verb.'
    }
    return ''
  }
  return { topics: [...topics].sort().slice(0, 32), missingCategories, unconfirmed, scopeIssue, issue }
}
