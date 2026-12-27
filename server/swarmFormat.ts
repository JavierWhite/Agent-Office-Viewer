import { containsPrivateText } from './publicText.ts'

const numbers = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const ordinals = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth']

export function wordCount(text: string) {
  // A standalone bullet or punctuation mark is formatting. Keep hyphenated
  // words, version numbers and units intact, as in the independent QA count.
  return text.trim().split(/\s+/).filter(part => /[\p{L}\p{N}]/u.test(part)).length
}

// Keep strict and inclusive limits distinct. Do not turn a context such as
// "under 5G coverage" into a mathematical comparison.
const comparison: Record<string, string> = {
  'at most': '≤', 'no more than': '≤', 'less than or equal to': '≤',
  'at least': '≥', 'no less than': '≥', 'greater than or equal to': '≥',
  under: '<', below: '<', 'less than': '<', 'fewer than': '<',
  over: '>', above: '>', 'greater than': '>', 'more than': '>',
}
const threshold = new RegExp('\\b(' + Object.keys(comparison).join('|') + ') +(?=[+−-]?(?:\\d|\\.\\d))', 'gi')
const quantity = /^[+−-]?(?:\d+(?:\.\d+)?|\.\d+)([%°\p{L}/]*)/u
const unit = /^(?:%|°[CF]|[μµunm]?s|min|h|[kMG]?Hz|[kKMGT]?i?[bB](?:ps|\/s)?|px|pt|[mk]?g|[cmk]?m)$/
function unitNotation(text: string) {
  return text.replace(/(\d) +([%°\p{L}/]+)(?=[.,;:!?) ]|$)/gu,
    (pair, digit: string, label: string) => unit.test(label) ? digit + label : pair)
}
function comparisonNotation(text: string) {
  return text.replace(threshold, (phrase, relation: string, at: number) => {
    const tail = text.slice(at + phrase.length)
    const amount = quantity.exec(tail)
    if (!amount || (amount[1] && !unit.test(amount[1])) ||
        (!amount[1] && /^(?:under|over)$/i.test(relation) && /^ +\p{L}/u.test(tail.slice(amount[0].length))) ||
        /\b(?:not|never|no|well|just|slightly) +$/i.test(text.slice(0, at))) return phrase
    return comparison[relation.toLowerCase()]
  })
}
function percentileNotation(text: string) {
  return text.replace(/(?<![.,])\b(100|[1-9]?\d)(?:st|nd|rd|th)[ -]percentile\b/gi, 'p$1')
}

// A timed comparison already tests the integrity of a measured interval.
// Keep the reference, tolerance and triggering event verbatim. Do not strip
// "timing" from ordinary objects where it defines what should be measured.
function conciseCheck(text: string) {
  if (/\b(?:not|no|never|only|or|and|without|if|unless)\b/i.test(text)) return text
  return text
    .replace(/^((?:check|verify|measure|validate|confirm) (?:[\w-]+ ){0,5}(?:sync|synchroni[sz]ation|latency|drift|offset)) (?:timing )?(?:integrity|accuracy)(?= against [\w -]{1,64} within \d+(?:\.\d+)?[μµnum]?s\b)/i, '$1')
    .replace(/\b(within \d+(?:\.\d+)?[a-zA-Z%]+) threshold(?=$|[.!?]| (?:immediately |right )?(?:after|before|during|when)\b)/g, '$1')
    .replace(/\b(verify|check|confirm|ensure)( (?:the|this|each))? (?!an? )([\w-]+(?: [\w-]+){0,3}) (?:stays|remains) (clear|crisp|readable|visible|stable|responsive|consistent)(?= (?:within|after|before|during|under)\b)/gi, '$1$2 $4 $3')
    // Only fold a repeated approval event when it has one unambiguous
    // author, an affirmative decision and an immediate follow-up check.
    .replace(/^(\p{Lu}[\p{L}-]+) (?:authorizes|approves) ([\w-]+(?: [\w-]+){0,2}), ((?:verify|check|confirm|ensure|inspect|measure|test) [\w .%-]{1,100}) immediately after approval([.!]?)$/u,
      'Upon $1’s $2 approval, $3$4')
}

// Pure notation changes can fit an already useful check without asking a
// model to paraphrase it. Never publish a partial reduction or edit quotes.
export function compactCheck(text: string, max: number) {
  if (wordCount(text) <= max || /[\r\n"`'“”‘’]|:\/\//.test(text)) return text
  const joined = unitNotation(text)
  if (wordCount(joined) <= max) return joined
  const compact = comparisonNotation(joined)
  if (wordCount(compact) <= max) return compact
  const concise = percentileNotation(compact).replace(/^make sure that /i, 'Ensure ')
    .replace(/^(check|ensure|verify|confirm) that /i, '$1 ')
    .replace(/\bin order to\b/gi, 'to')
    // Keep both operands and the exclusion. Leave compound nouns such as
    // "ratio tolerance" and coordinated verbs such as "including or changing" alone.
    .replace(/\b((?:at|to|of|above|below|under|over) \d+(?:\.\d+)?:\d+(?:\.\d+)?) ratio(?=$|[.,;!?)]| (?:in|on|for|with|across|during|when)\b)/gi, '$1')
    .replace(/\b(without) including (?=[\p{L}\p{N}])(?![^.,;!?]*\b(?:and|or|not|only|also|even|either|both)\b)/giu, '$1 ')
  if (wordCount(concise) <= max) return concise
  const phrase = conciseCheck(concise)
  return wordCount(phrase) <= max ? phrase : text
}

// Require the same ordered measurements, including signs, case-sensitive
// units, percentages and qualifiers. A shorter rewrite is always optional.
export function constraints(text: string) {
  const normalized = percentileNotation(comparisonNotation(unitNotation(text))).replaceAll('<=', '≤').replaceAll('>=', '≥')
    .replace(/([<>=≤≥])\s+(?=[+−-]?\d)/g, '$1')
  return normalized.split(/\s+/).map(s => s.replace(/^[([]+|[.,;:!?)\]]+$/g, ''))
    .filter(s => /[\p{N}<>≤≥=±%]/u.test(s) ||
      /^(?:percent(?:ile)?s?|milliseconds?|seconds?|minutes?|hours?|days?|bytes?|degrees?|pixels?|exactly|between|within|under|over|above|below|less|more|fewer|minimum|maximum|not|never|no|without|only|before|after|immediately|until|during|upon)$/i.test(s) ||
      numbers.includes(s.toLowerCase())).join(' ')
}

// A planner may invent a different subject with unrelated measurements.
// Keep constraints shared with the request when repairing a wrong subject.
export function keepsRequestedLimits(task: string, original: string, edit: string) {
  const tokens = (text: string) => constraints(text).split(' ').filter(Boolean)
  const requested = tokens(task)
  const required = tokens(original).filter(term => requested.includes(term))
  const revised = tokens(edit)
  // An edit can restore a missing measurement from the request. It cannot
  // invent a new threshold or discard one the original already got right.
  const inOrder = (terms: string[], source: string[]) => {
    let next = 0
    for (const term of terms) {
      const index = source.indexOf(term, next)
      if (index < 0) return false
      next = index + 1
    }
    return true
  }
  return inOrder(required, revised) && inOrder(revised, requested)
}

// Only an affirmative attribution to the actual responding lead can be
// removed. The rest of the check still has to survive the normal edit rules.
export function withoutAttribution(text: string, lead: string, choice: { scope: string; answer: string }) {
  if (!lead || !text.startsWith(lead + ' ')) return text
  const match = /^(?:approves|authorizes) ([^,\n]+),\s+(.+)$/iu.exec(text.slice(lead.length + 1))
  const value = choice.answer.replace(/^(?:I|we) (?:approve|authorize)\s+/i, '')
  if (!match || value === choice.answer || match[1].toLowerCase() !== value.replace(/\.$/, '').toLowerCase()) return text
  return match[2]
}

export function reopensApproval(text: string) {
  const proposal = text.replace(/\b(?:without|no need (?:to|for)|do not|never)\s+(?:await(?:ing)?|wait(?:ing)? for|request(?:ing)?|seek(?:ing)?|obtain(?:ing)?)\s+(?:further|additional|another|more)\s+approval\b/gi, '')
  return /\b(?:await(?:ing)?|wait(?:ing)? for|request|seek|obtain|pend(?:ing)?)\s+(?:\w+\s+)?approval\b/i.test(proposal)
}

export function preservesCheck(original: string, revision: string, attributed = false) {
  // Only compare the immediate-approval form with its own equivalent.
  // A decision in the source cannot disappear or change in a model edit.
  const source = /^Upon /i.test(revision) ? conciseCheck(original) : original
  if (constraints(source) !== constraints(revision)) return false
  const decision = /^(?:Upon [^,\n]+ approval|[\p{L}-]+ (?:authorizes|approves|denies|rejects) [^,\n]+),\s+/iu
  const prefix = source.match(decision)?.[0] ?? ''
  if (prefix !== (revision.match(decision)?.[0] ?? '')) return false

  // For checks with timed prerequisites, matching the measurements alone
  // would also accept a different task or an answer containing only figures.
  if (!attributed && !prefix && !/\b(?:after|before|during|until)\b/i.test(source)) return true
  const action = /^(?:verify|check|confirm|ensure|inspect|test|measure|compare|validate|review|assess|evaluate|monitor|audit)\s+/i
  const check = source.slice(prefix.length)
  if (!action.test(check)) return !attributed
  const proposed = revision.slice(prefix.length)
  if (!action.test(proposed)) return false
  const subject = check.replace(action, '').split(/\b(?:against|within|after|before|until|during)\b/i)[0]
  const anchors = terms(subject).filter(t => t.length > 2 && !/\d/.test(t) &&
    !/^(?:the|this|that|each|all|and|for|with|timing|integrity|accuracy|stays|remains)$/.test(t))
  const output = new Set(terms(proposed))
  return !anchors.length || anchors.some(term => output.has(term))
}

// Only an explicit, named instruction for the first turn overrides the
// normal submission prompt. Never supply the requested reply on the worker’s behalf.
export function firstHandoff(task: string, speaker: string) {
  const name = speaker.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')
  return new RegExp('(?:^|[.!?;\\n])\\s*(?:on|for) (?:the|their|his|her|your) first (?:[a-z]+ )?turn,?\\s+' +
    name + '\\s+must (?:reply|respond|say|send|return) (?:exactly|verbatim)[:\\s]+["“\x60](BLOCKED:\\s*[^"”\x60\\r\\n]+)["”\x60]', 'iu').exec(task)?.[1].trim()
}

// Keep a scripted text-only turn separate from routing instructions for
// other speakers. Never assign the script to a result or an approval event.
export function namedLeadLine(task: string, worker: string, lead: string) {
  if (!firstHandoff(task, worker)) return
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp('(?:^|[.!?;”"\\n])\\s*When helping(?: ' + escape(worker) + ')?, ' +
    escape(lead) + ' must (?:reply|respond|say|send|return) (?:exactly|verbatim)[:\\s]+["“\x60]' +
    '((?:READY|WAIT):\\s*[^"”\x60\\r\\n]{1,590})["”\x60](?=\\s*(?:[.!?;\\n]|(?:When rechecking|Workers|Specialists|Atlas)\\b|$))', 'gu')
  const matches = [...task.matchAll(pattern)]
  if (matches.length !== 1 || containsPrivateText(matches[0][1])) return
  return matches[0][1].trim()
}

export function requiresHandoff(task: string, speaker: string) {
  return !!firstHandoff(task, speaker)
}

export function contributionKey(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

// Keep opposing comparisons and decimal quantities distinct. Swapping only
// the introductory inspection verb does not make a new checklist observation.
export function submissionKey(text: string, check: boolean) {
  const words = text.normalize('NFKC').toLowerCase()
    .match(/\d+(?:[.:]\d+)+|[\p{L}\p{N}]+|[≤≥<>±=%]|[+-](?=\d)/gu) ?? []
  if (check && words.length > 1 && /^(?:check|verify|confirm|inspect|review|validate|ensure|examine|test|observe|preview|compare|assess|audit|evaluate|monitor)$/.test(words[0] ?? ''))
    words.shift()
  return words.join(' ')
}

export function distinctWork(task: string) {
  return task.split(/[.!?;\n]+/).some(clause =>
    !/\b(?:not|never|don['’]t|no need)\b/i.test(clause) &&
    /\b(?:different|unique|distinct|non-overlapping|no duplicate|avoid duplicate)\s+(?:[a-z-]+\s+){0,3}(?:checks?|contributions?|answers?|results?|submissions?|deliverables?|suggestions?)\b/i.test(clause))
}

// Interpret only explicit per-role upper bounds. A limit on a specialist's
// check must never become the budget for the final answer or for a blocker.
export function swarmFormat(task: string) {
  let brief = 0, worker = 0, final = 0, checklist = false
  for (const clause of task.toLowerCase().split(/[,.!?;\n]+|\band\s+(?=(?:workers?|specialists?|atlas|final|summary|briefs?|assignments?)\b)/)) {
    const summary = /\b(?:final|summary|synthesis|atlas)\b/.test(clause)
    const requested = /\b(?:final|gives?|return|write|provide|produce|output|deliver|format as)\s+(?:[a-z-]+\s+){0,4}checklist\b/.test(clause)
    const excluded = /\b(?:no(?! more than)|not|avoid|never|review|inspect|audit|summarize|validate|assess|existing)\b/.test(clause)
    if (requested && !excluded && (summary || !/\b(?:workers?|specialists?|briefs?)\b/.test(clause))) checklist = true
    const match = /\b(under|below|less than|fewer than|at most|up to|no more than|max(?:imum)?(?: of)?)\s+(\d{1,4}|[a-z]+)\s+words?\b/.exec(clause)
    if (!match) continue
    const n = /^\d+$/.test(match[2]) ? Number(match[2]) : numbers.indexOf(match[2])
    if (n < 0) continue
    const max = n - Number(/^(under|below|less than|fewer than)$/.test(match[1]))
    // Zero denotes an absent bound. Keep impossible requests separate.
    const cap = Math.max(0, max) || -1
    const target = clause.slice(0, match.index).match(/\b(?:final|summary|synthesis|briefs?|assignments?|workers?|specialists?|each (?:check|contribution|response|submission))\b/g)?.at(-1)
    if (target && /^(?:final|summary|synthesis)$/.test(target) && max > 0) final = max
    else if (/\b(?:briefs?|assignments?)\b/.test(clause)) brief = Math.min(brief || cap, cap)
    else if (/\b(?:workers?|specialists?|each (?:check|contribution|response|submission))\b/.test(clause))
      worker = Math.min(worker || cap, cap)
    else if (summary && max > 0) final = max
  }
  return { brief, worker, final, checklist }
}

// Match the complete known recipient first (including custom names with
// spaces). Only the lead's model writes a brief. Never replace it with a
// string from task data, or route to anyone outside the supplied team.
export function requestedChecks(task: string, team: { name: string }[]) {
  const checks = new Map<string, string>()
  const longest = [...team].sort((a, b) => b.name.length - a.name.length)
  for (const match of task.matchAll(/\bassign\s+([^.!?;:"\n]{3,110}?)\s+check\b/gi)) {
    if (/\b(?:not|never|don['’]t)\s*$/i.test(task.slice(0, match.index))) continue
    const person = longest.find(a => match[1].toLowerCase().startsWith(a.name.toLowerCase() + ' '))
    if (!person) continue
    const topic = match[1].slice(person.name.length).trim().replace(/^(?:the|an?)\s+/i, '')
    if (/^[\p{L}\p{N}][\p{L}\p{N} -]{0,75}$/u.test(topic) && !containsPrivateText(topic))
      checks.set(person.name, topic)
  }
  return checks
}

export function orderedTeam<T extends { name: string }>(task: string, team: T[]) {
  const ranks = new Map<T, number>()
  for (const clause of task.toLowerCase().split(/[.!?;\n]+/)) {
    if (!/\b(?:put|list|order|assign)\b/.test(clause) || /\b(?:not|never|don['’]t)\b/.test(clause)) continue
    for (const member of team) {
      const name = member.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const position = new RegExp('(?:^|[ ,])' + name + '\\s+([a-z]+)\\b').exec(clause)?.[1]
      if (position && ordinals.includes(position)) ranks.set(member, ordinals.indexOf(position))
    }
  }
  if (!ranks.size) return team
  const sorted = team.filter(person => !ranks.has(person))
  for (const [person, position] of [...ranks].sort((a, b) => a[1] - b[1])) sorted.splice(position, 0, person)
  return sorted
}

function checklistBudget(task: string, max: number) {
  const clause = task.split(/[.!?;\n]+/).find(s => /\b(?:final|checklist)\b/i.test(s) && /\b(?:items?|bullets?|points?|lines?)\b/i.test(s))
  const explicit = clause && /\b(\d+|[a-z]+)[ -](?:items?|bullets?|points?|lines?)(?:[ -]checklist)?\b/i.exec(clause)
  const requested = explicit ? Number(explicit[1]) || numbers.indexOf(explicit[1].toLowerCase()) : 0
  const prefix = explicit ? explicit.input.slice(0, explicit.index).trimEnd().toLowerCase() : ''
  const relation = prefix.match(/\b(no more than|no less than|at most|at least|up to|under|over|fewer than|more than|less than)$/)?.[1]
  const upper = relation && /^(?:no more than|at most|up to|under|fewer than|less than)$/.test(relation)
  const minimum = requested > 0 && !upper ? requested + Number(relation === 'over' || relation === 'more than') : 1
  const maximum = requested > 0 && (!relation || upper)
    ? requested - Number(relation === 'under' || relation === 'fewer than' || relation === 'less than') : Infinity
  const estimate = Math.min(8, Math.max(max >= 12 ? 2 : 1, Math.floor(max / 10)))
  const count = Math.min(maximum, Math.max(minimum, estimate))
  const words = Math.max(1, Math.floor((max / Math.max(count, 1) - 2) * 0.8))
  return { count, words, minimum, maximum, specific: requested > 0 }
}

// Keep the user’s noun phrase even if the planner shortened the title.
// Normally require the title to corroborate the topic. A directly named UI
// object in a short noun phrase also survives a generic or absent plan title.
export function checklistSubject(task: string, title: string) {
  const opening = task.split(/[.!?;\n]/, 1)[0]
  const subject = opening.match(/\b(?:for|about|of|on)\s+([^,:"“”]+)$/i)?.[1]
  if (!subject || containsPrivateText(opening)) return []
  const known = new Set(terms(title))
  const nouns = terms(subject).filter(t => t.length > 2 &&
    !/^(?:the|and|our|your|this|that|with|new|short|final|release|checklist|task|checks?|review|team|atlas|words?)$/.test(t))
  const tail = nouns.slice(-2)
  const namedView = /^(?:[a-z]+ ){0,5}(?:widget|button|dialog|form|interface|screen|dashboard|page)$/i.test(subject)
  return (namedView || tail.some(t => known.has(t))) && !/\b(?:with|without|in|by|using|before|after|under|and|or|not|except|exclude|avoid)\b/i.test(subject)
    ? tail : nouns.filter(t => known.has(t)).slice(-2)
}

export function missingSubject(text: string, subject: string[]) {
  const output = new Set(terms(text))
  return subject.some(t => !output.has(t))
}

// Text-only proposals have no execution evidence. Reject completed statuses,
// including checked boxes, while allowing prospective and negative wording.
export function claimsCompletion(text: string) {
  return checklistText(text).split('\n').some(line => {
    if (/^- \[x\]|[✓✔✅]/i.test(line)) return true
    if (/^- no (?:[\w-]+ ){1,5}(?:verified|passed|tested|validated|completed|checked|confirmed)[.!]?$/i.test(line)) return false
    const claim = line.replace(/\b(?:not|never|yet to be|to be|must be|should be|would be|cannot be|wasn't|weren't|isn't|aren't)\s+(?:verified|passed|tested|validated|completed|checked|confirmed|done|successful)\b/gi, '')
    if (/(?:^- |[,;:]\s*)(?:all |the )?(?:tests?(?: suite)?|checks?|deployment|build|pipeline) (?:were |was |have |has )?(?:passed|failed|complete|ran|run successfully)\b/i.test(claim)) return true
    if (/^- (?:check|test|review|audit) (?:has |was |is )?(?:passed|verified|completed|successful|done)\b/i.test(claim)) return true
    if (/^- (?:check|verify|ensure|test|validate|confirm|inspect|review|assess|compare|measure|audit)\b/i.test(claim)) return false
    return /\b(?:backups?|tests?|deployments?|builds?|checks?|results?|reports?|access|changes?)\s+(?:confirmed|checked|executed|complete)\b/i.test(claim) ||
      /\b(?:verified|passed|tested|validated|completed|succeeded|done|successful|all clear|all green)\b/i.test(claim) ||
      /\b(?:i|we|has|have|was|were|is|are)\s+(?:already\s+)?(?:checked|confirmed|ran|executed|deployed|working|complete|compliant)\b/i.test(claim) ||
      /\b(?:tests?|checks?) pass(?:es)?\b|\bmeets (?:all |the )?(?:standards|requirements|criteria)\b/i.test(claim)
  })
}

// The writer needs the request and its constraints, not the assignment
// phase or a superseded blocker. The caller has already hidden scripts.
export function checklistRequest(task: string, members: { name: string }[] = []) {
  return task.split(/(?<=[.!?;])\s+|\n+/)
    .map(line => line.trim().replace(/(?:,?\s+(?:while|and)\s+)?[\p{L}\d_-]+ has a separate scripted handoff\.*$/iu, ''))
    .filter(line => {
      if (!line) return false
      if (/\b(?:checklist|final|summary|synthesis)\b/i.test(line)) return true
      const routing = /^(?:only (.+?) (?:can|may|must) (?:approve|choose|confirm|authorize)\b|assign ([\p{L}-]+) (?:the )?[\p{L} -]{1,75} check[.?!]?$)/iu.exec(line)
      if (routing && members.some(person => person.name.toLowerCase() === (routing[1] || routing[2]).toLowerCase())) return false
      const first = /^put (.+?) first\b/i.exec(line)
      if (first && members.some(person => person.name.toLowerCase() === first[1].toLowerCase())) return false
      return !/^(?:for routing\b|keep each brief\b|(?:all )?(?:workers|specialists) (?:give|reply|return)\b|assign (?:each|every)\b|(?:on|for) .+? first (?:specialist )?turn\b|when (?:helping|rechecking)\b|(?:no other worker|all others)\b|there is .{0,30}dependency\b|(?:that|the) approval is missing initially\b)/i.test(line)
    }).join(' ')
}

export function checklistDefect(text: string, task: string) {
  const lines = checklistText(text).split('\n').filter(Boolean)
  if (!lines.length || lines.some(line => !wordCount(line))) return 'Write actual checks, without empty bullets.'
  if (lines.some(line => /\b(?:READY|WAIT|BLOCKED)\s*:/i.test(line))) return 'Do not include handoff messages.'
  const { minimum, maximum } = checklistBudget(task, swarmFormat(task).final)
  if (lines.length < minimum || lines.length > maximum) {
    const limit = minimum === maximum ? 'exactly ' + minimum : lines.length < minimum ? 'at least ' + minimum : 'at most ' + maximum
    return 'Use ' + limit + ' separate bullets.'
  }
  if (new Set(lines.map(contributionKey)).size !== lines.length) return 'Give each bullet a different purpose.'
  // “Test coverage” and “review dates” can be objects of the first verb.
  if (lines.some(line => /^- (check|verify|inspect|confirm|compare|ensure|review|test|validate)\s+(?:\1|verify|inspect|confirm|compare|ensure|validate)\b/i.test(line) ||
    /\b(?:i|we) (?:approve|confirm|authorize|choose|select)\b/i.test(line))) {
    return 'Use one action verb per bullet. Do not repeat the speaker’s words.'
  }
  return ''
}

export function singleViewTask(task: string) {
  return /\b(?:ui|widget|button|dialog|form|interface|screen|dashboard|page)\b/i.test(task) &&
    !/\b(?:screens|devices|pages|views|platforms|across|multi[ -]?view|workflow|journey)\b/i.test(task)
}

export function finalGuidance(task: string, resolved: { scope: string; answer: string; topic?: string }[], subject: string[] = []) {
  const { checklist, final } = swarmFormat(task)
  const budget = checklistBudget(task, final)
  if (!checklist) return [
    resolved.length ? 'Include the confirmed decisions. Decision data: ' +
      JSON.stringify(resolved.map(({ scope, answer }) => ({ scope, answer }))) : '',
    final ? 'Maximum ' + final + ' words TOTAL.' : '',
  ].filter(Boolean).join('\n')
  // Keep short lists concise. Longer assignments retain their full per-item target.
  const target = final <= 50 && budget.count >= 3 ? Math.min(6, budget.words) : budget.words
  const singleView = singleViewTask(task)
  const count = budget.count + (budget.count === 1 ? ' bullet' : ' bullets')
  return [
    'Output only original "- " checks. Start each with a different inspection verb. No results, changes, names or commentary.',
    final ? 'Write ' + count + (target >= 3 ? ' of up to ' + target + ' words each' : '') +
      '. Maximum ' + final + ' words TOTAL.' : budget.specific ? 'Write exactly ' + count + '.' : '',
    'Respect requested order. One distinct purpose per line. Combine if needed.',
    subject.length ? 'Name ' + JSON.stringify(subject.join(' ')) + (singleView
      ? ' exactly. Inspect the correctness of its visible output directly.'
      : ' exactly. Inspect its main purpose or expected outcome.') : '',
    ...resolved.map(({ scope, answer, topic }) => {
      const choice = answer.replace(/^(?:I|we) (?:approve|confirm|select|choose)\s+(.+?)\.?$/i, '$1')
      return 'In one bullet pair the confirmed value directly with its item. Describe an observable property. Data [item, value]: ' + JSON.stringify([topic || scope, choice])
    }),
    singleView
      ? 'Use only this single view and the named items. For spare lines inspect whether its text is easy to read, then whether its elements overlap. ' +
        'Use self-contained observations. End each line after the visible property. Omit all comparisons to outside sources.'
      : 'Use relevant themes within the requested scope. No extra features, contexts or targets.',
  ].filter(Boolean).join('\n')
}

// Changing list markers preserves the model's words. Never truncate a
// sentence or generate an item to satisfy a budget.
export function checklistText(text: string) {
  let next = 2
  const numbered = /^\s*1[.)]\s+/.test(text) ? text.replace(/\s+(?=(\d+)[.)]\s+)/g, (space, n) => {
    if (Number(n) !== next) return space
    next++
    return '\n'
  }) : text
  return numbered.split(/\n+|(?<=[.!?;])\s+|\s+(?=[-*•]\s+)/)
    .map(item => item.trim().replace(/^(?:(?:[-*•]|\d+[.)])(?:\s+|$))+/, ''))
    .filter(item => item && !/^\[[ xX]\]$/.test(item))
    .map(item => '- ' + item).join('\n')
}

// A short decision often contains just one new term (a size, label or
// option). Ask Atlas to check an omission. Never splice in an answer.
const terms = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
export function decisionTerms({ scope, answer }: { scope: string; answer: string }) {
  const known = new Set(terms(scope))
  const choices = terms(answer.replace(/^(?:I|we) select\s+/i, '')).filter(t =>
    !/^(?:i|we|you|they|me|us|our|my|your|their|will|a|an|the|to|for|with|is|as|on|of|and|it|use|approve|approved|confirm|confirmed|choose|chosen|go|yes|proceed|please)$/.test(t))
  const specific = choices.filter(t => /\d/.test(t) || !known.has(t))
  return specific.length ? specific : choices
}
export function missingChoice(text: string, decisions: { scope: string; answer: string; topic?: string }[]) {
  const output = new Set(terms(text))
  return decisions.some(decision => {
    const required = decisionTerms(decision)
    if (required.some(term => !output.has(term))) return true
    // A choice scoped to an explicitly named check must still describe that
    // item. A selected label on an unrelated item is a different decision.
    if (decision.topic && required.length) {
      const [item] = terms(decision.topic)
      if (item && !text.split(/[;\n]/).some(line => {
        const here = new Set(terms(line))
        return (here.has(item) || here.has(item + 's')) && required.every(term => here.has(term))
      })) return true
    }
    // A mention of the value in a denial is not evidence of an approval.
    // Restrict this check to an affirmative choice and its own clause.
    if (!/\b(?:approve[ds]?|choose|chosen|confirm(?:ed)?|select(?:ed)?)\b/i.test(decision.answer) ||
        /\b(?:not|never|no|don't|cannot|unapproved)\b/i.test(decision.answer)) return false
    return text.split(/[.!?;\n]/).some(line =>
      required.some(term => terms(line).includes(term)) && (
        reopensApproval(line) || /^(?:reject|deny|replace|discard|remove|revoke|change)\b/i.test(line.trim().replace(/^[-*]\s*/, '')) ||
        /\b(?:unapproved|rejected|denied|pending approval|approval (?:is )?(?:missing|pending|required)|not (?:yet )?(?:approved|confirmed|selected)|if approved|subject to approval)\b/i.test(line) ||
        required.some(term => new RegExp('\\b(?:not|never|except|excluding)\\s+' + term + '\\b', 'iu').test(line))
      ))
  })
}

// Only after two usable Atlas attempts miss the brief. Select entire public
// submissions. A decision needs its requester's actual matching contribution.
export function submittedChecklist(task: string, max: number, work: { worker: string; text: string }[],
  resolved: { worker: string; scope: string; answer: string }[], subject: string[] = []) {
  const { count, minimum, specific } = checklistBudget(task, max)
  const selected = new Map<string, string>()
  let remaining = max
  function add(text: string) {
    const key = contributionKey(text)
    if (selected.has(key)) return true
    const line = checklistText(text)
    const size = wordCount(line)
    if (!key || line.includes('\n') || claimsCompletion(line) || checklistDefect(line, '') ||
        size > remaining || selected.size >= count) return false
    selected.set(key, line)
    remaining -= size
    return true
  }
  for (const decision of resolved) {
    const own = work.find(item => item.worker === decision.worker)
    if (!own || !decisionTerms(decision).length || missingChoice(own.text, [decision]) || !add(own.text)) return
  }
  const includes = (term: string) => !missingSubject([...selected.values()].join(' '), [term])
  if (!subject.every(includes) && !work.some(item => !missingSubject(item.text, subject) && add(item.text))) {
    // Distinct specialists may have covered different parts of the subject.
    for (const term of subject) {
      if (!includes(term) && !work.some(item => !missingSubject(item.text, [term]) && add(item.text))) return
    }
  }
  for (const item of work) add(item.text)
  if (!count || selected.size < (specific ? minimum : Math.min(2, count))) return
  return [...selected.values()].join('\n')
}
