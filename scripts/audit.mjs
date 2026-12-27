import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { inspectBytes } from './privacy-check.mjs'

const root = realpathSync(resolve(import.meta.dirname, '..'))
const build = process.argv.includes('--build')
const findings = new Map()
let count = 0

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
    if (!/\.(?:css|html|js|json|md|mjs|ps1|ts|tsx|yaml)$|^\.gitignore$|^LICENSE$/.test(file) ||
        /^(?:art|config|state|src\/(?:private-portraits|assets)|\.tmp|\.agent-office|\.codex|\.claude)\//.test(file) ||
        bytes.includes(0)) flags.push('outside the source-only package')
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
