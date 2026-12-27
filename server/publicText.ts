import { isIP } from 'node:net'

// Reject the whole public field. A value may span multiple lines or appear
// again in a code block, so replacing a single match can still disclose it.
const credential = /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w+|glpat-[\w-]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{32,}|xox[baprs]-[\w-]{16,}|hf_\w{25,}|npm_\w{30,}|eyJ[\w-]{12,}\.[\w-]{10,}\.[\w-]{12,})/i
const assignment = /(?:(?:api|access|private|secret)[-_ ]?key|password|passwd|secret|token|authorization|cookie|credentials?)["'*\x60]*\s*[:=]\s*\S/i
const authentication = /\b(?:bearer\s+\S+|basic\s+[\w+./=-]{16,})|-----BEGIN (?:[\w-]+ )*PRIVATE KEY-----|\b[a-z][\w+.-]{0,24}:\/\/[^\s/@]+@/i
const internal = /<think\b|(?:^|[^\w])(?:system[-_ ]?)?(?:prompt|tool[-_ ]?(?:calls?|arguments?)|argv|previous|transcript)["'*\x60]*\s*[:=]/i
const location = /(?:[a-z]:[\\/]+users[\\/]|\/(?:home|Users)\/|\\\\[\w.-]+\\)|\b[\w-]+\.(?:lan|corp|home\.arpa|internal)\b/i

export function containsPrivateText(text: string) {
  const value = text.normalize('NFKC').replace(/\p{Cf}/gu, '')
  if (credential.test(value) || assignment.test(value) || authentication.test(value) ||
      internal.test(value) || location.test(value)) return true
  for (const [address] of value.matchAll(/\b(?:\d{1,3}\.){3}\d{1,3}\b|[\da-f:]{0,36}::[\da-f:]{0,36}|(?:[\da-f]{1,4}:){7}[\da-f]{1,4}/gi)) {
    if (isIP(address) && !address.startsWith('127.') && address !== '::1' && address !== '::') return true
  }
  return false
}

export function publicText(text: string, task = '') {
  const request = task.trim()
  if (request && text.trim() === request) return '[request]'
  if (containsPrivateText(text)) return /^\s*\**BLOCKED\b/i.test(text) ? 'BLOCKED: [redacted]' : '[redacted]'
  const value = request.length >= 16 ? text.replaceAll(request, '[request]') : text
  return value.trim().slice(0, 24000)
}
