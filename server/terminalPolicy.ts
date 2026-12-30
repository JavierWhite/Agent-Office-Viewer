import type { TerminalRisk } from '../src/types/terminal.ts'

// Decides which kinds of risk a typed command carries. This prevents accidents.
// It is not a sandbox: scripts, programs and shell functions still run freely.
export type Dialect = 'bash' | 'powershell'
interface Segment { words: string[]; targets: string[]; piped: boolean }

const maxDepth = 8

// Find the parenthesis closing the one before `start`, ignoring quoted ones.
function closing(text: string, start: number, escape: string) {
  let depth = 1
  let quote = ''
  for (let i = start; i < text.length; i++) {
    const c = text[i]
    if (c === escape && quote !== "'") i++
    else if (quote) { if (c === quote) quote = '' }
    else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')' && !--depth) return i
  }
  return text.length
}

// Split a line into simple commands, including those inside substitutions.
export function segments(text: string, dialect: Dialect, depth = 0): Segment[] {
  const bash = dialect === 'bash'
  const escape = bash ? '\\' : '`'
  const found: Segment[] = []
  let current: Segment = { words: [], targets: [], piped: false }
  let word = ''
  let started = false
  let redirect = false
  const heredocs: { end: string; tabs: boolean }[] = []
  const nested = (inner: string) => {
    if (depth < maxDepth) found.push(...segments(inner, dialect, depth + 1))
  }
  function finishWord() {
    if (!started) return
    if (redirect) current.targets.push(word)
    else current.words.push(word)
    word = ''
    started = redirect = false
  }
  function finish(piped = false) {
    finishWord()
    redirect = false
    if (current.words.length || current.targets.length) found.push(current)
    // A line may break right after the pipe.
    else piped ||= current.piped
    current = { words: [], targets: [], piped }
  }
  function substitution(at: number) {
    const end = closing(text, at, escape)
    nested(text.slice(at, end))
    word += '$()'
    started = true
    return end
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const next = text[i + 1]
    if (c === escape) {
      if (next === '\r' && text[i + 2] === '\n') i++
      else if (next !== '\n' && next !== undefined) { word += next; started = true }
      i++
    } else if (!bash && c === '@' && (next === '"' || next === "'") && /^\r?\n/.test(text.slice(i + 2))) {
      // A here-string is plain text up to its closing marker.
      const end = text.indexOf('\n' + next + '@', i + 2)
      word += 'text'
      started = true
      i = end < 0 ? text.length : end + 2
    } else if (c === "'") {
      let end = i + 1
      const ansi = bash && text[i - 1] === '$'
      while (end < text.length && text[end] !== "'") end += ansi && text[end] === '\\' ? 2 : 1
      word += text.slice(i + 1, end)
      started = true
      i = end
    } else if (c === '"') {
      started = true
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === escape && i + 1 < text.length) word += text[++i]
        else if (text[i] === '$' && text[i + 1] === '(') i = substitution(i + 2)
        else if (bash && text[i] === '`') {
          const end = text.indexOf('`', i + 1)
          nested(text.slice(i + 1, end < 0 ? undefined : end))
          i = end < 0 ? text.length : end
        } else word += text[i]
      }
    } else if (bash && c === '`') {
      const end = text.indexOf('`', i + 1)
      nested(text.slice(i + 1, end < 0 ? undefined : end))
      word += '$()'
      started = true
      i = end < 0 ? text.length : end
    } else if ((c === '$' || (bash && (c === '<' || c === '>'))) && next === '(') {
      i = substitution(i + 2)
    } else if (c === '$' && next === '{') {
      const end = text.indexOf('}', i)
      word += text.slice(i, end < 0 ? undefined : end + 1)
      started = true
      i = end < 0 ? text.length : end
    } else if (c === '#' && !started) {
      const end = text.indexOf('\n', i)
      i = end < 0 ? text.length : end - 1
    } else if (c === '\n') {
      finish()
      for (const { end, tabs } of heredocs.splice(0)) {
        for (;;) {
          const stop = text.indexOf('\n', i + 1)
          const line = text.slice(i + 1, stop < 0 ? undefined : stop)
          i = stop < 0 ? text.length : stop
          if (stop < 0 || (tabs ? line.replace(/^\t+/, '') : line) === end) break
        }
      }
    } else if (bash && c === '<' && next === '<' && text[i + 2] !== '<') {
      finishWord()
      const match = /^<<(-?)[ \t]*(?:'([^']*)'|"([^"]*)"|\\?([^\s;|&<>()]+))/.exec(text.slice(i))
      if (match) {
        heredocs.push({ end: match[2] ?? match[3] ?? match[4], tabs: !!match[1] })
        i += match[0].length - 1
      } else i++
    } else if (c === '<' || c === '>') {
      // A number directly before the arrow names a stream, not an argument.
      if (/^[\d*]$/.test(word)) { word = ''; started = false }
      finishWord()
      while (text[i + 1] === c) i++
      if (text[i + 1] === '&') { i++; while (/[\d-]/.test(text[i + 1] ?? '')) i++ }
      else {
        if (text[i + 1] === '|') i++
        redirect = true
      }
    } else if (c === '|') {
      finish(next !== '|')
      if (next === '|' || next === '&') i++
    } else if (c === ';' || c === '&' || c === '(' || c === ')') finish()
    else if (!bash && (c === '{' || c === '}')) finish()
    else if (/\s/.test(c)) finishWord()
    else { word += c; started = true }
  }
  finish()
  return found
}

// Programs that run the command given in their arguments, with the options
// that take a separate value.
const wrappers: Record<string, string> = {
  sudo: 'ughpCTRrtD', doas: 'uC', pkexec: 'u', gsudo: 'u', command: '', builtin: '', exec: 'a', env: 'uC', nohup: '',
  time: 'fo', nice: 'n', ionice: 'cnp', setsid: '', stdbuf: 'ioe', timeout: 'sk', xargs: 'InPLdEsa', watch: 'n',
  busybox: '', npx: 'p', bunx: '', wsl: 'de', caffeinate: 'tw',
}
const keywords = new Set(['!', '{', '}', 'if', 'then', 'elif', 'else', 'do', 'while', 'until', 'try', 'finally'])
const admin = new Set(['sudo', 'su', 'doas', 'pkexec', 'runas', 'gsudo'])
const shells = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'csh', 'tcsh', 'ash', 'cmd', 'powershell', 'pwsh', 'wsl'])
const deletes = new Set(['rm', 'rmdir', 'rd', 'del', 'erase', 'ri', 'remove-item'])
const always: Partial<Record<TerminalRisk, Set<string>>> = {
  delete: new Set(['shred', 'srm', 'wipe', 'rimraf', 'clear-recyclebin']),
  disk: new Set(['fdisk', 'sfdisk', 'cfdisk', 'gdisk', 'sgdisk', 'parted', 'wipefs', 'blkdiscard', 'mke2fs', 'mkswap',
    'diskpart', 'format', 'format-volume', 'clear-disk', 'initialize-disk', 'remove-partition']),
  system: new Set(['shutdown', 'reboot', 'halt', 'poweroff', 'telinit', 'stop-computer', 'restart-computer', 'bcdedit',
    'userdel', 'deluser', 'remove-localuser', 'set-executionpolicy', 'killall5']),
  shell: new Set(['iex', 'invoke-expression', 'enter-pssession', 'chroot']),
}

const base = (word: string) => word.split(/[\\/]/).at(-1)!.toLowerCase().replace(/\.(?:exe|cmd|bat|com|ps1)$/, '')
// A short option on its own or grouped with others, such as -f in -xdf.
const short = (args: string[], letters: string) =>
  args.some(arg => /^-[a-z\d]+$/i.test(arg) && [...letters].some(letter => arg.includes(letter)))
// GNU tools accept any unambiguous start of a long option.
const long = (args: string[], ...names: string[]) => args.some(arg => names.some(name =>
  arg.length > 4 && name.startsWith(arg.split('=')[0])))
// PowerShell accepts any unambiguous start of a parameter name.
const parameter = (args: string[], name: string, least = 2) => args.some(arg => {
  const text = arg.toLowerCase().split(':')[0]
  return text.length >= least && name.startsWith(text)
})
const slash = (args: string[], letter: string) =>
  args.some(arg => new RegExp('^(?:/[a-z:-]+)*/' + letter + '(?:/[a-z:-]+)*$', 'i').test(arg))

function gitRisk(args: string[]) {
  let at = 0
  while (args[at]?.startsWith('-')) at += /^(?:-[cC]|--(?:git-dir|work-tree|namespace|exec-path))$/.test(args[at]) ? 2 : 1
  const rest = args.slice(at + 1)
  const stop = rest.indexOf('--')
  const flags = stop < 0 ? rest : rest.slice(0, stop)
  switch (args[at]) {
    case 'reset': return long(flags, '--hard', '--merge')
    case 'clean': return (short(flags, 'f') || long(flags, '--force')) && !short(flags, 'n') && !long(flags, '--dry-run')
    case 'push': return short(flags, 'fd') || rest.some(arg => /^[+:]./.test(arg)) ||
      long(flags, '--force', '--force-with-lease', '--mirror', '--delete', '--prune')
    case 'branch': return short(flags, 'D') || ((short(flags, 'd') || long(flags, '--delete')) &&
      (short(flags, 'f') || long(flags, '--force')))
    case 'checkout': return short(flags, 'f') || long(flags, '--force') || stop >= 0 || rest.includes('.')
    case 'switch': return short(flags, 'f') || long(flags, '--force', '--discard-changes')
    case 'restore': return !long(flags, '--staged') && !short(flags, 'S') || long(flags, '--worktree') || short(flags, 'W')
    case 'stash': return ['drop', 'clear'].includes(rest[0])
    case 'reflog': return ['expire', 'delete'].includes(rest[0])
    case 'worktree': return rest[0] === 'remove' && (short(flags, 'f') || long(flags, '--force'))
    case 'filter-branch': case 'filter-repo': return true
    case 'update-ref': return short(flags, 'd')
    case 'gc': return flags.some(arg => arg === '--prune=now' || arg === '--prune=all')
  }
  return false
}

const valued = /^-(?:ex\w*|ep|wd|wo\w*|w|wi\w*|in\w*|if|o|of|ou\w*|config\w*|settings\w*|custom\w*)$/i

function shellRisk(name: string, args: string[], add: (risk: TerminalRisk) => void, depth: number) {
  const run = (text: string, language: Dialect) => inspect(text, language, add, depth + 1)
  if (name === 'cmd') {
    const at = args.findIndex(arg => /^\/[ck]/i.test(arg))
    // /k keeps the new shell open after its command.
    if (at < 0 || /^\/k/i.test(args[at])) add('shell')
    if (at >= 0) run([args[at].slice(2), ...args.slice(at + 1)].join(' '), 'powershell')
    return
  }
  if (name === 'powershell' || name === 'pwsh') {
    // Drop options such as -ExecutionPolicy together with their value.
    args = args.filter((arg, i) => !valued.test(arg) && !valued.test(args[i - 1] ?? ''))
    const at = args.findIndex(arg => /^[-/]c/i.test(arg) && '-command'.startsWith(arg.toLowerCase().replace('/', '-')))
    const file = args.some(arg => /^[-/]f/i.test(arg) && '-file'.startsWith(arg.toLowerCase().replace('/', '-')))
    const positional = args.findIndex(arg => !/^[-/]/.test(arg))
    if (parameter(args, '-noexit', 4) || parameter(args, '-encodedcommand') || args.includes('-ec')) add('shell')
    if (at >= 0) run(args.slice(at + 1).join(' '), 'powershell')
    else if (!file && !args.some(arg => /^-(?:-?version|-?help|v|h|\?)$/i.test(arg))) {
      if (positional < 0 || args[positional] === '$()') add('shell')
      else run(args.slice(positional).join(' '), 'powershell')
    }
    return
  }
  if (args.some(arg => arg === '--version' || arg === '--help')) return
  const command = args.findIndex(arg => /^-[a-z]*c$/i.test(arg))
  if (command >= 0) {
    const text = args[command + 1] ?? ''
    // The text comes from another command, such as a download.
    if (text.includes('$()')) add('shell')
    return run(text, 'bash')
  }
  const at = args.findIndex(arg => !/^[-+]/.test(arg))
  if (at < 0 || args[at] === '$()' || args[at].startsWith('/dev/') || short(args.slice(0, at), 'is')) add('shell')
}

function check(segment: Segment, dialect: Dialect, add: (risk: TerminalRisk) => void, depth: number) {
  if (depth > maxDepth) return
  let { words } = segment
  if (segment.targets.some(target => /^\/dev\/(?:sd|hd|vd|xvd|nvme|mmcblk|disk|mapper)|^\\\\\.\\physicaldrive/i.test(target)))
    add('disk')
  // xargs, find and a PowerShell pipeline pass a list of files to delete.
  let list = segment.piped && dialect === 'powershell'
  for (;;) {
    while (words.length && (/^\w+\+?=/.test(words[0]) || keywords.has(words[0]))) words = words.slice(1)
    if (dialect === 'powershell' && /^\$[\w:]+$/.test(words[0] ?? '') && /^[-+*/]?=/.test(words[1] ?? '')) words = words.slice(2)
    if (!words.length) return
    const name = base(words[0])
    const args = words.slice(1)
    if (!Object.hasOwn(wrappers, name)) break
    if (name === 'command' && short(args.slice(0, 1), 'vV')) return
    if (admin.has(name)) add('admin')
    if (name === 'wsl') {
      if (args.includes('--unregister')) add('delete')
      if (args.some(arg => /^(?:--shutdown|--terminate|-t)$/.test(arg))) add('system')
    }
    let at = 0
    while (args[at] && (args[at].startsWith('-') || /^\w+=/.test(args[at]))) {
      if (name === 'env' && /^(?:-S|--split-string)$/.test(args[at])) { at++; break }
      if (args[at] === '--') { at++; break }
      const option = /^-(?:[a-z\d]*)([a-z])$/i.exec(args[at])
      at += option && wrappers[name].includes(option[1]) ? 2 : 1
    }
    if (name === 'timeout') at++
    if (admin.has(name) && at >= args.length && (short(args, 'is') || long(args, '--login', '--shell'))) add('shell')
    if (name === 'wsl' && at >= args.length && !args.some(arg => arg.startsWith('--'))) add('shell')
    if (name === 'xargs') list = true
    words = args.slice(at)
    if ((name === 'env' || name === 'watch') && words[0]?.includes(' '))
      return inspect(words.join(' '), 'bash', add, depth + 1)
  }
  const name = base(words[0])
  const args = words.slice(1)
  for (const [risk, names] of Object.entries(always)) if (names.has(name)) add(risk as TerminalRisk)
  if (admin.has(name)) {
    add('admin')
    if (name === 'su') {
      const at = args.findIndex(arg => arg === '-c' || arg === '--command')
      if (at < 0) add('shell')
      else inspect(args[at + 1] ?? '', 'bash', add, depth + 1)
    } else if (name === 'runas') inspect(args.at(-1) ?? '', 'powershell', add, depth + 1)
  } else if (shells.has(name)) shellRisk(name, args, add, depth)
  else if (deletes.has(name)) {
    if (list || args.some(arg => /^-(?:rf|fr)$/i.test(arg)) || (name === 'rm' && dialect === 'bash' && short(args, 'rR')) ||
        long(args, '--recursive') || parameter(args, '-recurse') || slash(args, 's') ||
        args.some(arg => /(?:^|[\\/])(?:\*|\.\*|\*\.\*|\.\[.*\]\*)$|^\$_/.test(arg))) add('delete')
  } else if (name === 'git') { if (gitRisk(args)) add('git') }
  else if (name.startsWith('mkfs')) add('disk')
  switch (name) {
    case '.': case 'source': if (args[0] === '$()') add('shell'); break
    case 'eval': return inspect(args.join(' '), dialect, add, depth + 1)
    case 'find': {
      if (args.includes('-delete')) add('delete')
      args.forEach((arg, i) => {
        if (!/^-(?:exec|execdir|ok|okdir)$/.test(arg)) return
        const end = args.findIndex((word, j) => j > i && (word === ';' || word === '+'))
        const run = args.slice(i + 1, end < 0 ? undefined : end)
        if (deletes.has(base(run[0] ?? ''))) add('delete')
        check({ words: run, targets: [], piped: false }, dialect, add, depth + 1)
      })
      break
    }
    case 'dd': if (args.some(arg => arg.startsWith('of=') && arg !== 'of=/dev/null')) add('disk'); break
    case 'rsync': if (args.some(arg => /^--(?:del|delete.*|remove-source-files)$/.test(arg))) add('delete'); break
    case 'robocopy': if (args.some(arg => /^\/(?:mir|purge|move?)$/i.test(arg))) add('delete'); break
    case 'chmod': case 'chown': case 'chgrp':
      if (short(args, 'R') || long(args, '--recursive')) add('system')
      break
    case 'icacls': case 'cacls': if (slash(args, 't')) add('system'); break
    case 'takeown': if (slash(args, 'r')) add('system'); break
    case 'init': if (/^[016s]$/i.test(args[0] ?? '')) add('system'); break
    case 'systemctl': case 'service': case 'launchctl': case 'sc':
      if (args.some(arg => /^(?:stop|disable|mask|isolate|poweroff|reboot|halt|kexec|suspend|hibernate|rescue|emergency|delete|remove|bootout|unload)$/i
        .test(arg))) add('system')
      break
    case 'kill': if (args.at(-1) === '-1' && args.length > 1) add('system'); break
    case 'crontab': if (short(args, 'r')) add('system'); break
    case 'reg': if (/^(?:delete|import|restore)$/i.test(args[0] ?? '')) add('system'); break
    case 'vssadmin': case 'wbadmin': if (args.some(arg => /^delete$/i.test(arg))) add('disk'); break
    case 'cipher': if (args.some(arg => /^\/w/i.test(arg))) add('disk'); break
    case 'cryptsetup': if (args.some(arg => /^(?:luksFormat|erase|luksErase)$/i.test(arg))) add('disk'); break
    case 'diskutil': if (args.some(arg => /^(?:erase|partition|zero|secureErase|reformat)/i.test(arg))) add('disk'); break
    case 'start-process': case 'saps': case 'start':
      if (args.some(arg => /^(?:-verb:)?runas$/i.test(arg))) add('admin')
      break
  }
  // Deletion through .NET, such as [IO.Directory]::Delete('build', $true).
  if (dialect === 'powershell' && /^\[(?:System\.)?IO\.Directory\]::Delete$/i.test(words[0])) add('delete')
}

function inspect(text: string, dialect: Dialect, add: (risk: TerminalRisk) => void, depth: number) {
  if (depth > maxDepth) return
  for (const segment of segments(text, dialect, depth)) check(segment, dialect, add, depth)
}

export function risks(text: string, dialect: Dialect): TerminalRisk[] {
  const found = new Set<TerminalRisk>()
  inspect(text, dialect, risk => found.add(risk), 0)
  return [...found]
}

const unclear = new Set(['cd', 'chdir', 'sl', 'set-location', 'pushd', 'popd', 'push-location', 'pop-location',
  'source', '.', 'eval', 'alias', 'set-alias', 'xargs'])

// The commands on a line that always mean the same thing in the same folder.
// Nothing is returned for a line with variables, wildcards, pipes, nested
// commands or a change of folder.
export function plainCommands(text: string, dialect: Dialect) {
  const line = text.replace(/\s\d?>\s*(?:&\d|\/dev\/null|\$null)(?=\s|;|$)/g, '')
  if (/[$`(){}<>|*?[\]~%@]|(?:^|[^&])&(?:[^&]|$)/.test(line)) return []
  const found = segments(line, dialect)
  if (found.some(({ words }) => unclear.has(base(words[0] ?? '')))) return []
  return found.map(segment => {
    const risks = new Set<TerminalRisk>()
    check(segment, dialect, risk => risks.add(risk), 0)
    return { words: segment.words, risks: [...risks] }
  })
}
