import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { inspectBytes } from './privacy-check.mjs'

const root = realpathSync(resolve(import.meta.dirname, '..'))
const build = process.argv.includes('--build')
const findings = new Map()
let count = 0

// Exact, visually checked demo captures only. Keep scanning PNG metadata.
// Replacement screenshots require fresh human review before updating these hashes.
const screenshots = new Map([
  ['docs/screenshots/office.png', 'c24c5ea6ed3b582927c2b3312d0c58b1c451325fcb18d7589c3afd4a1aa94fd8'],
  ['docs/screenshots/welcome.png', '8644c6661124365fbbfbb486f7ffcffc1e0778f9cdbd1853fe64de0940dc240b'],
  ['docs/screenshots/profile.png', '712da5953772586a259ca1b3ef2e99de4424944016ae8c79c3d2ba0a9bbf0a29'],
  ['docs/screenshots/settings.png', '7fb0d0cc73272c75971b7c44202489b70318472969b6a9b21387bf8052c9e4a8'],
])

function scan(dir = '') {
  for (const entry of readdirSync(dir || '.', { withFileTypes: true })) {
    if (!dir && ['.git', 'node_modules', 'dist'].includes(entry.name)) continue
    const file = (dir ? dir + '/' : '') + entry.name
    const info = lstatSync(file)
    if (info.isSymbolicLink() || realpathSync(file) !== resolve(file)) throw Error()
    if (info.isDirectory()) {
      scan(file)
      continue
    }
    if (!info.isFile() || info.size > 192 * 1024 * 1024 || info.nlink !== 1) throw Error()
    count++
    const bytes = readFileSync(file)
    const flags = inspectBytes(file, bytes)
    if (/data:(?:image|audio|video|model|font)\//i.test(bytes.toString('utf8'))) flags.push('embedded media')
    const reviewed = !build && screenshots.has(file) &&
      screenshots.get(file) === createHash('sha256').update(bytes).digest('hex')
    if (!reviewed && (!/\.(?:cs|css|html|js|json|md|mjs|ps1|sh|ts|tsx|wsb|yaml)$|^\.(?:gitignore|gitattributes)$|^LICENSE$/.test(file) ||
        /^(?:art|config|state|src\/(?:private-portraits|assets)|\.tmp|\.agent-office|\.codex|\.claude)\//.test(file) ||
        bytes.includes(0))) flags.push('outside the source-only package')
    for (const flag of flags) findings.set(flag, (findings.get(flag) ?? 0) + 1)
  }
}

try {
  process.chdir(root)
  if (build && (realpathSync('dist') !== resolve('dist') || lstatSync('dist').isSymbolicLink())) throw Error()
  scan(build ? 'dist' : '')
  if (count === 0) throw Error()
  console.log('Checked', count, build ? 'build files' : 'working files', Object.fromEntries(findings))
  if (findings.size) {
    console.error('HOLD. Investigate every finding privately.')
    process.exitCode = 1
  }
  if (!build && existsSync('.git')) {
    // Keep all original index, reachable history, commit and tag checks once there is a repository.
    const gitRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', windowsHide: true })
    if (realpathSync(gitRoot.trim()) !== root) throw Error()
    execFileSync(process.execPath, ['scripts/privacy-check.mjs'], { stdio: 'inherit', windowsHide: true })
  } else if (!build) {
    console.log('No local Git metadata. Index and history checks require a new repository here.')
  }
} catch {
  console.error('HOLD. Local privacy verification did not complete.')
  process.exitCode = 2
}
