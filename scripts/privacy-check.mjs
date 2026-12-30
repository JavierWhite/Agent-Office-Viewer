// Read-only offline audit. No matching content, secrets or identities in output.
import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync, readdirSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { isIPv6 } from 'node:net'
import { basename, resolve } from 'node:path'
import { gunzipSync, inflateSync, zstdDecompressSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import { once } from 'node:events'

const limit = 192 * 1024 * 1024
const home = homedir()
const username = basename(home)
const machine = hostname().split('.')[0].toLowerCase()
const pathRx = /(?:[a-z]:[\\/]+(?:users|documents and settings)[\\/]+|\/(?:home|Users)\/)[\w.-]+/ig
const keyRx = /(?:\b(?:sk-(?:proj-|ant-|svcacct-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[\w]{25,}|github_pat_\w{30,}|glpat-[\w-]{16,}|AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16}|AIza[\w-]{32,}|xox[baprs]-[\w-]{16,}|hf_\w{25,}|npm_\w{30,}|eyJ[\w-]{12,}\.[\w-]{10,}\.[\w-]{12,})|-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|(?:bearer|basic)\s+[a-z\d_.+/=-]{20,}|(?:https?|postgres(?:ql)?|mongodb(?:\+srv)?|redis|mysql):\/\/[^\s/:@"'<>]+:[^\s/@"'<>]+@)/i
const assigned = /(?:^|[^\w])(?:api[_-]?key|access[_-]?(?:token|key)|client[_-]?secret|secret[_-]?key|private[_-]?key|auth[_-]?token|password|passwd|refresh[_-]?token|secret|token)["']?\s*[:=]\s*(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"',;)}\]]{8,}))/ig
const forbiddenName = /(?:^|\/)(?:\.env(?:\.(?!example$)[^/]*)?|\.npmrc|\.netrc|\.pypirc|\.mcp\.json|opencode\.jsonc?|\.codex\/config\.toml|\.ssh\/.*|\.aws\/.*|id_(?:rsa|ed25519|ecdsa)|credentials?(?:\.json)?|secrets?\.json|[^/]+\.(?:pem|key|p12|pfx|kdbx)|\.agent-office\/.+|(?:AgentOffice|state)\/(?:(?:roster|history|services|idle-cleanup|session-options)\.json|usage\/[^/]+\.jsonl|[^/]+\.proposal\.json))$/i
const privateNet = /\b(?:[a-z\d_-]+\.(?:lan|corp|home\.arpa)|(?!(?:this|[a-z])\.internal)[a-z\d_-]+\.internal)\b|\\\\[a-z\d][\w.-]{1,62}\\(?:share|users|home|data|projects)\b/i
const ipv6 = /(?<![a-z\d:])(?:[a-f\d]{0,4}:){2,7}[a-f\d]{0,4}(?![a-z\d:])/gi
const ip = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/g
const placeholder = /^(?:example|sample|fake|synthetic|placeholder|redacted|your[_-]|test[-_]|dummy|changeme|undefined|process\.env)/i

function textChecks(text, flags) {
  if (keyRx.test(text)) flags.add('credential signature')
  if (text.includes('@')) for (const [, host] of text.matchAll(/\b[a-z\d._%+-]{1,64}@([a-z\d.-]{1,253}\.[a-z]{2,})\b/ig)) {
    if (!/(?:^|\.)(?:invalid|test|example|example\.(?:com|net|org)|noreply\.github\.com)$/i.test(host)) {
      flags.add('possible email')
      break
    }
  }
  for (const [, double, single, bare] of text.matchAll(assigned)) {
    if (!placeholder.test(double ?? single ?? bare)) { flags.add('credential assignment'); break }
  }
  if (/\b(?:port|tunnel)\s+\d{4,5}\s+tunnel\b|\b\d{4,5}\s+tunnel\b/i.test(text)) flags.add('tunnel configuration')
  for (const [p] of text.matchAll(pathRx)) {
    const person = p.split(/[\\/]/).at(-1)
    if (!/^(?:example|user|name|test|public|runner|dev|you|alice|bob|me)$/i.test(person))
      flags.add('personal path')
  }
  if (privateNet.test(text)) flags.add('private network name')
  if (text.includes(':')) for (const [addr] of text.matchAll(ipv6)) {
    if (addr !== '::' && addr !== '::1' && isIPv6(addr)) { flags.add('IPv6'); break }
  }
  for (const [addr] of text.matchAll(ip)) {
    const [a,b,c,d] = addr.split('.').map(Number)
    if ([a,b,c,d].some(n => n > 255) || a === 127 || addr === '0.0.0.0' ||
      (a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) continue
    flags.add(a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 169 && b === 254) ? 'private IPv4' : 'IPv4 or dotted version')
  }
  const lower = text.toLowerCase()
  if (username.length >= 4 && lower.includes(username.toLowerCase())) flags.add('local account identifier')
  if (machine.length >= 5 && !['localhost','desktop'].includes(machine) && lower.includes(machine))
    flags.add('local machine identifier')
}
function png(data, flags) {
  let at = 8
  while (at + 12 <= data.length) {
    const size = data.readUInt32BE(at), type = data.toString('ascii', at+4, at+8)
    if (at + 12 + size > data.length) break
    const value = data.subarray(at+8, at+8+size)
    if (type !== 'IDAT' && type !== 'fdAT') {
      textChecks(value.toString('latin1'), flags)
      if (type === 'zTXt' || type === 'iTXt') {
        const start = value.indexOf(0) + 1
        if (type === 'zTXt' || value[start] === 1) {
          const offset = type === 'zTXt' ? start + 1 :
            value.indexOf(0, value.indexOf(0, start + 2) + 1) + 1
          textChecks(inflateSync(value.subarray(offset), {maxOutputLength:limit}).toString('utf8'), flags)
        }
      }
    }
    at += size+12
    if (type === 'IEND') {
      if (at < data.length) textChecks(data.toString('latin1', at), flags)
      return
    }
  }
  flags.add('unreadable PNG metadata')
}
// Read the GLB manifest and embedded image metadata, not the numeric vertex buffers.
function glb(bytes, flags) {
  if (bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length ||
      bytes.toString('ascii', 16, 20) !== 'JSON') throw new Error()
  const end = 20 + bytes.readUInt32LE(12)
  const manifest = JSON.parse(bytes.toString('utf8', 20, end))
  textChecks(JSON.stringify(manifest), flags)
  if (end === bytes.length) return
  if (bytes.toString('ascii', end+4, end+8) !== 'BIN\0' || end+8+bytes.readUInt32LE(end) !== bytes.length) throw new Error()
  for (const image of manifest.images ?? []) {
    if (image.uri !== undefined) {
      if (image.uri.startsWith('data:')) flags.add('embedded data URI needs review')
      continue
    }
    const view = manifest.bufferViews[image.bufferView]
    const at = end + 8 + (view.byteOffset ?? 0)
    if (view.buffer !== 0 || at < end+8 || at + view.byteLength > bytes.length) throw new Error()
    const value = bytes.subarray(at, at+view.byteLength)
    if (image.mimeType === 'image/png') png(value, flags)
    else textChecks((value.toString('latin1').match(/[\x20-\x7e]{10,}/g) ?? []).join('\n'), flags)
  }
}
function mp3(bytes, flags) {
  if (bytes.toString('ascii',0,3) === 'ID3') {
    const end = 10 + bytes.subarray(6,10).reduce((n, i) => n*128+i, 0)
    if (end > bytes.length) throw new Error()
    const tags = bytes.subarray(10,end)
    textChecks(tags.toString('utf8').replaceAll('\0',''), flags)
  }
  textChecks(bytes.toString('latin1',Math.max(0,bytes.length-128)), flags)
  // Also check long embedded strings outside the conventional ID3 tags.
  textChecks((bytes.toString('latin1').match(/[\x20-\x7e]{20,}/g) ?? []).join('\n'), flags)
}
// Owner-reviewed, byte-exact public objects only. No author or domain exemption.
const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex')
const publicLicense = new Set([
  'f1d37a3c060357c563ec53599b0a709f3fa5157f53bce96413fe70a46f2a593a',
  'a8fdbe78b0366ee15db2b0e108870648c33cfcd3f3e81b996d6409771ec21b6b',
])
const reviewedCommits = new Map([
  ['3a17e67e36d36eca22a106f63c6751657d8f414b8a218a14ed73837426eeb232', 'founding commit'],
  ['22a7419b9adf56f46c2fe7925b0af313c335140eb0460f051d3c7ab266873776', 'PR #1 merge (3376677)'],
  ['45282c741c3ebbde8930f13bc6d7306023226afe37d624093d4abefe4c4ef68e', 'PR #2 merge (1256bf0)'],
  ['97d719a5186c1ac3aaaeafd3754c87a6ccc4a804130172e192e5ee3f832c9505', 'PR #3 merge (a7f1063)'],
  ['8da4c5d091669d0e34e4b29b2464caf4793cf60496e6dbc80477e8e8587f7c97', 'PR #4 merge (09b12a0)'],
  ['9f7ce0206c3aef5db35dfdc39af4e79272b2209bc4520c55576f1785fadacec8', 'PR #5 merge (51a53f1)'],
  ['8695a4c061699aa72a032eb927503e462ace8407add8a0e4b431b26149ffe600', 'PR #7 merge (a1a9756)'],
  ['0fd2653b22e9280b07ae715eeac12683706b85d38017be2a6d8fb1cec567bca6', 'PR #8 merge (f6d1f79)'],
])

// Owner-approved public service addresses, exact and only in commit or tag
// text. Everyone else at these domains is still reported.
const service = /<noreply@(?:github|anthropic)\.com>/g
export function inspectCommit(path, bytes) {
  const text = bytes.toString('latin1').replace(service, '<>')
  const flags = inspectBytes(path, Buffer.from(text, 'latin1'))
  if (/^(?:author|committer|tagger) .*<[^>\n]+@(?!(?:users\.)?noreply\.github\.com>)/m.test(text))
    flags.push('commit or tag email')
  return flags
}

export function inspectBytes(path, bytes) {
  const flags = new Set()
  if (forbiddenName.test(path) || /(?:^|\/)(?:\.claude\/settings\.local\.json|\.gnupg\/.*|[^/]+\.(?:db|sqlite\d*|log|blend\d+))$/i.test(path))
    flags.add('private file type')
  textChecks(path, flags)
  try {
    if (bytes.length > limit) throw new Error()
    if (/\.glb\.gz$/i.test(path)) bytes = gunzipSync(bytes, {maxOutputLength:limit})
    if (/\.blend\d*$/i.test(path)) {
      if (bytes.readUInt32LE(0) === 0xfd2fb528) bytes = zstdDecompressSync(bytes, {maxOutputLength:limit})
      if (bytes.readUInt16BE(0) === 0x1f8b) bytes = gunzipSync(bytes, {maxOutputLength:limit})
      if (bytes.toString('ascii',0,7) !== 'BLENDER' || !bytes.includes('ENDB')) throw new Error()
    }
    if (bytes.toString('ascii',0,4) === 'glTF' || /\.glb(?:\.gz)?$/i.test(path)) glb(bytes, flags)
    else if (/\.mp3$/i.test(path)) mp3(bytes, flags)
    else if (bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504e47) png(bytes, flags)
    else {
      const header = bytes.subarray(0,8192)
      const binary = header.includes(0)
      if (binary) {
        if (bytes.includes(Buffer.from(home,'utf16le'))) flags.add('personal path')
        if (bytes.includes(home) || bytes.includes(home.replaceAll('\\','/'))) flags.add('personal path')
        // Printable runs include embedded GLB JSON, Blender paths, metadata and scripts.
        const endian = header.toString('latin1')
        if (bytes[0] === 255 && bytes[1] === 254 || /^(?:[\x09-\x7e]\0){3,}/.test(endian))
          textChecks(bytes.toString('utf16le'), flags)
        else if (bytes[0] === 254 && bytes[1] === 255 || /^(?:\0[\x09-\x7e]){3,}/.test(endian))
          textChecks(Buffer.from(bytes).swap16().toString('utf16le'), flags)
        else textChecks((bytes.toString('latin1').match(/[\x20-\x7e]{6,}/g) ?? []).join('\n'), flags)
      } else textChecks(bytes.toString('utf8'), flags)
    }
  } catch { flags.add('could not inspect') }
  if (path === 'LICENSE' && flags.has('local account identifier') && publicLicense.has(fingerprint(bytes)))
    flags.delete('local account identifier')
  return [...flags]
}

const git = args => execFileSync('git',args,{encoding:'utf8',maxBuffer:limit,stdio:['ignore','pipe','pipe'],windowsHide:true})
async function main() {
  const root = realpathSync(git(['rev-parse','--show-toplevel']).trim())
  if (root !== realpathSync(process.cwd())) throw Error()
  process.chdir(root)
  const findings = new Map()
  const counts = {}
  function record(scope, path, flags) {
    counts[scope] = (counts[scope] ?? 0) + 1
    for (const flag of flags) {
      const key = scope + ' / ' + flag
      const files = findings.get(key) ?? []
      const unsafe = new Set()
      textChecks(path, unsafe)
      files.push(unsafe.size ? '[redacted path]' : path.replace(/[^a-z0-9_+./ -]/gi,'?').slice(0,175))
      findings.set(key, files)
    }
  }
  function checkFile(scope, path) {
    try {
      const stat = lstatSync(path)
      if (!stat.isFile() || stat.size > limit || realpathSync(path) !== resolve(path)) throw new Error()
      record(scope,path,inspectBytes(path,readFileSync(path)))
    } catch { record(scope,path,['missing or not a regular file']) }
  }
  function printResults() {
    console.log('Checked', counts)
    for (const [group,files] of findings) {
      console.log(group, files.length)
      if (process.argv.includes('--files')) for (const path of new Set(files)) console.log(group, path)
    }
    if (findings.size) {
      console.log('HOLD. Review findings locally before sharing. No matched values were printed.')
      process.exitCode = 1
    } else console.log('No known patterns detected. Review binary assets and the staged diff manually.')
  }
  if (process.argv.includes('--build')) {
    function walk(dir) {
      if (realpathSync(dir) !== resolve(dir)) throw new Error()
      for (const item of readdirSync(dir, { withFileTypes:true })) {
        const path = dir + '/' + item.name
        if (item.isDirectory()) walk(path)
        else checkFile('build',path)
      }
    }
    walk('dist')
    if (!counts.build) throw new Error()
    return printResults()
  }
  for (const path of git(['ls-files','-z','--cached','--others','--exclude-standard']).split('\0').filter(Boolean))
    checkFile('working',path)
  console.log('Checked working files',counts.working)
  const objects = new Map()
  function add(hash, scope, path) {
    const rows = objects.get(hash) ?? []
    rows.push({scope,path})
    objects.set(hash,rows)
  }
  for (const entry of git(['ls-files','--stage','-z']).split('\0').filter(Boolean)) {
    const match = /^\d+ ([a-f0-9]+) \d\t([\s\S]+)$/.exec(entry)
    if (!match) throw new Error()
    add(match[1],'index',match[2])
  }
  for (const row of git(['rev-list','--objects','--all']).split('\n').filter(Boolean)) {
    const [hash,...rest] = row.split(' ')
    add(hash,'history',rest.join(' ') || '[metadata]')
  }
  if (!objects.size) return printResults()
  const batch = spawn('git',['cat-file','--batch'],{stdio:['pipe','pipe','ignore'],windowsHide:true})
  const done = once(batch,'close')
  batch.stdin.end([...objects.keys()].join('\n')+'\n')
  const stream = batch.stdout[Symbol.asyncIterator]()
  let chunk = Buffer.alloc(0)
  async function more() {
    const part = await stream.next()
    if (part.done) throw new Error()
    chunk = part.value
  }
  for (const [hash, rows] of objects) {
    let line = ''
    while (!chunk.includes(10)) {
      line += chunk.toString('ascii')
      await more()
    }
    const end = chunk.indexOf(10)
    line += chunk.toString('ascii',0,end)
    chunk = chunk.subarray(end+1)
    const [id,type,raw] = line.split(' '), size = Number(raw)
    if (id !== hash || !Number.isSafeInteger(size) || size < 0) throw new Error()
    const data = Buffer.allocUnsafe(size <= limit ? size : 0)
    for (let at=0;at<size;) {
      if (!chunk.length) await more()
      const n = Math.min(size-at,chunk.length)
      if (data.length) chunk.copy(data,at,0,n)
      at += n
      chunk = chunk.subarray(n)
    }
    if (!chunk.length) await more()
    if (chunk[0] !== 10) throw new Error()
    chunk = chunk.subarray(1)
    for (const {scope,path} of rows) {
      if (type === 'tree') continue
      const flags = data.length !== size ? ['oversize object'] :
        type === 'commit' || type === 'tag' ? inspectCommit(path,data) : inspectBytes(path,data)
      const baseline = type === 'commit' && reviewedCommits.get(fingerprint(data))
      if (baseline) {
        const reviewed = new Set(['local account identifier', 'possible email', 'commit or tag email'])
        console.log('Verified unchanged public ' + baseline + '.')
        record('metadata', path, flags.filter(flag => !reviewed.has(flag)))
      } else record(type === 'blob' ? scope : 'metadata',path,flags)
    }
  }
  if ((await done)[0] !== 0) throw new Error()
  printResults()
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error('HOLD. The local privacy scan could not complete.')
    process.exit(2)
  })
}
