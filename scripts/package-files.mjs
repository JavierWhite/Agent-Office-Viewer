// Release staging. Never copy a whole checkout, dependencies or session directories.
import { readFileSync, writeFileSync, mkdirSync, realpathSync, lstatSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { join, resolve, dirname } from 'node:path'
import { inspectBytes } from './privacy-check.mjs'

const stage = process.argv[2]
if (!stage || !lstatSync(stage).isDirectory() || readdirSync(stage).length) throw Error('Expected an empty staging directory.')
const root = realpathSync(join(import.meta.dirname, '..'))
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
function write(name, input) {
  const file = join(stage, name)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, input, { flag: 'wx' })
}
function include(name) {
  const path = resolve(root, name)
  if (!lstatSync(path).isFile() || realpathSync(path) !== path) throw Error('Unexpected package path.')
  const bytes = readFileSync(path)
  if (inspectBytes(name, bytes).length) throw Error('Public package file failed audit: ' + name)
  write(name, bytes)
}

const server = [
  'agentTools', 'allocation', 'api', 'branchGraph', 'briefRepair', 'characters', 'checklistEvidence', 'claudeDesktop',
  'credits', 'dialogue', 'dispatch', 'feed', 'idleCleanup', 'officeMcp', 'officeSession', 'officeWindows', 'opencode',
  'paths', 'production', 'projectEdits', 'projectFiles', 'projectTests', 'projectWorkflow', 'publicText',
  'review', 'reviewFiles', 'reviewGit', 'roster', 'runner', 'services', 'session', 'setup', 'shutdown', 'snapshots',
  'staffingVote', 'start', 'swarmFormat', 'swarmHandoff', 'systemReport', 'usage', 'usageEvents', 'usageLogs', 'webModel',
]
const types = ['agent', 'agentTools', 'atlas', 'feed', 'idleCleanup', 'production', 'projectWorkflow',
  'review', 'services', 'sessionOptions', 'systemReport', 'usage']
for (const file of [
  'package.json', 'LICENSE', 'server/officeMcpWorker.mjs',
  'src/data/agents.ts', 'src/data/crew.ts', 'src/data/personalities.ts', 'src/data/registry.json',
  'src/engine/workflow.ts', 'src/engine/usage.ts',
  ...server.map(name => 'server/' + name + '.ts'),
  ...types.map(name => 'src/types/' + name + '.ts'),
]) include(file)
include('dist/index.html')
const assets = readdirSync(join(root, 'dist', 'assets'))
if (!assets.length) throw Error('Build missing.')
for (const name of assets) {
  if (!/^[\w-]+\.(?:js|css)$/.test(name)) throw Error('Unexpected browser asset.')
  include('dist/assets/' + name)
}
const linux = process.argv[3] === 'ubuntu'
const start = readFileSync(join(root, linux ? 'packaging/ubuntu/START.md' : 'packaging/windows/START.md'))
if (linux) {
  const launcher = readFileSync(join(root, 'packaging/ubuntu/Agent-Office.sh'))
  if (inspectBytes('Agent-Office.sh', launcher).length) throw Error('Check the Ubuntu launcher.')
  write('Agent-Office.sh', launcher.toString('utf8').replaceAll('\r\n', '\n'))
}
if (inspectBytes('START.md', start).length) throw Error('Check the startup guide.')
write('Start here.txt', start)

// Keep the exact published notices for code included in the browser bundle.
// The two cookie libraries include their authors' public contact information.
// New or locally modified notices require review before packaging.
function notice(name, digest, parent = import.meta.url) {
  const main = createRequire(parent).resolve(name)
  let dir = dirname(main)
  while (dir !== dirname(dir) && !readdirSync(dir).includes('package.json')) dir = dirname(dir)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json')))
  if (pkg.name !== name || pkg.license !== 'MIT') throw Error('Check dependency license: ' + name)
  const license = readdirSync(dir).find(file => /^license(?:\.md)?$/i.test(file))
  const bytes = readFileSync(join(dir, license))
  if (hash(bytes) !== digest) throw Error('Notice changed: ' + name)
  write('notices/' + name + '.txt', bytes)
  return main
}
const react = 'da6d3703ed11cbe42bd212c725957c98da23cbff1998c05fa4b3d976d1a58e93'
const router = '77c9ee6a9c5d5782fb0c50b50d101189116314c14f7df0a1b0d385fc96a7ba49'
notice('react', react)
notice('scheduler', react, notice('react-dom', react))
const route = notice('react-router', router, notice('react-router-dom', router))
notice('cookie', 'c02110eedc16c7114f1a9bdc026c65626ce1d9c7e27fd51a8e0feee8a48a6858', route)
notice('set-cookie-parser', 'c5c6c5183a789d122f267c405f685037efb87e27fcde28ab1dd7378a2d2f5962', route)
notice('tailwindcss', '60e0b68c0f35c078eef3a5d29419d0b03ff84ec1df9c3f9d6e39a519a5ae7985')
