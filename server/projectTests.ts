import { spawn, execFile } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { cp, realpath, symlink } from 'node:fs/promises'
import { delimiter, dirname, isAbsolute, join, relative } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { ProjectSpec, ProjectInfo, TestResult } from '../src/types/atlas.ts'
import { object, parse } from './session.ts'
import { invocation, LocalTaskError } from './runner.ts'
import { crew } from '../src/data/crew.ts'
import { projectRoot, contains, writable, type Workspace } from './projectFiles.ts'

const win = process.platform === 'win32'
const system = join(process.env.SystemRoot || 'C:\\Windows', 'System32')
let picking = false
export async function pickFolder() {
  if (!win) throw new LocalTaskError('Enter the full path to a local folder on this machine.')
  if (picking) throw new LocalTaskError('A folder picker is already open.')
  picking = true
  try {
    return await new Promise<string>((resolve, reject) => {
      const pwsh = join(dirname(process.execPath), '..', '..', 'native', 'powershell', 'pwsh.exe')
      const modern = existsSync(pwsh)
      const script = modern
        ? [
            '$ErrorActionPreference="Stop"',
            'Add-Type -AssemblyName PresentationFramework',
            '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)',
            '$dialog=[Microsoft.Win32.OpenFolderDialog]::new()',
            '$dialog.Title="Select a project for Atlas"',
            'if($dialog.ShowDialog()){[Console]::Write($dialog.FolderName)}',
          ]
        : [
            '$ErrorActionPreference="Stop"',
            'Add-Type -AssemblyName System.Windows.Forms',
            '[System.Windows.Forms.Application]::EnableVisualStyles()',
            '[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)',
            '$dialog=[System.Windows.Forms.FolderBrowserDialog]::new()',
            '$dialog.Description="Select a project for Atlas"',
            '$dialog.ShowNewFolderButton=$false',
            '$owner=[System.Windows.Forms.Form]::new()',
            '$owner.TopMost=$true',
            'if($dialog.ShowDialog($owner) -eq "OK"){[Console]::Write($dialog.SelectedPath)}',
            '$dialog.Dispose()',
            '$owner.Dispose()',
          ]
      execFile(
        modern ? pwsh : join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-STA', '-Command', script.join(';')],
        { windowsHide: true, timeout: 180000, encoding: 'utf8' },
        (err, stdout) => {
          if (err)
            reject(
              new LocalTaskError('Could not open the folder picker. Enter the full project path instead.'),
            )
          else resolve(stdout.trim())
        },
      )
    })
  } finally {
    picking = false
  }
}

const labels = {
  node: 'node --test',
  pnpm: 'pnpm test',
  npm: 'npm test',
  unittest: 'python -m unittest discover',
  pytest: 'python -m pytest -q',
  go: 'go test ./...',
  cargo: 'cargo test --offline',
  npmBuild: 'npm run build',
  pnpmBuild: 'pnpm build',
}
type Runner = keyof typeof labels
function binary(tool: 'python' | 'go' | 'cargo') {
  const executable = win ? tool + '.exe' : tool === 'python' ? 'python3' : tool
  const dirs = (process.env.PATH || '')
    .split(delimiter)
    .filter((p) => isAbsolute(p) && !/[\\/]Microsoft[\\/]WindowsApps[\\/]?$/i.test(p))
  if (win && tool === 'python') dirs.push(join(dirname(process.execPath), '..', '..', 'python'))
  return dirs.map((dir) => join(dir, executable)).find((file) => existsSync(file))
}
function packageTool(id: 'pnpm' | 'npm') {
  const file = id === 'pnpm' ? 'pnpm.mjs' : 'npm-cli.js'
  for (const dir of [
    dirname(process.execPath),
    ...(process.env.PATH || '').split(delimiter).filter(isAbsolute),
  ]) {
    for (const root of [dir, dirname(dir)]) {
      const path = join(root, 'node_modules', id, 'bin', file)
      if (existsSync(path)) return path
    }
  }
}

export function buildCommands() {
  return (['npmBuild', 'pnpmBuild'] as const)
    .filter((id) => !win || packageTool(id === 'npmBuild' ? 'npm' : 'pnpm'))
    .map((id) => ({ id, label: labels[id] }))
}

export function inspectProject(input: unknown, directory?: string): ProjectInfo {
  const path = projectRoot(input, directory)
  const tests: ProjectInfo['tests'] = []
  function add(id: Runner) {
    tests.push({ id, label: labels[id] })
  }
  try {
    const files = readdirSync(path, { withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => f.name)
    if (files.includes('package.json') && lstatSync(join(path, 'package.json')).size < 160 * 1024) {
      const scripts = object(parse(readFileSync(join(path, 'package.json'), 'utf8')).scripts)
      if (typeof scripts.test === 'string' && scripts.test.trim()) {
        for (const id of ['pnpm', 'npm'] as const) if (!win || packageTool(id)) add(id)
      }
    }
    if (files.some((f) => /\.py$|^(?:pyproject.toml|requirements.txt|pytest.ini|setup.cfg)$/.test(f))) {
      const python = binary('python')
      if (python) {
        add('unittest')
        if (
          !win ||
          existsSync(join(dirname(python), 'Lib', 'site-packages', 'pytest')) ||
          files.includes('pytest.ini')
        )
          add('pytest')
      }
    }
    if (files.includes('go.mod') && binary('go')) add('go')
    if (files.includes('Cargo.toml') && binary('cargo')) add('cargo')
    add('node')
    return { path, tests }
  } catch {
    throw new LocalTaskError('Could not read the project. Check folder permissions.')
  }
}
export function projectSpec(input: unknown, directory?: string): ProjectSpec {
  const data = object(input)
  const info = inspectProject(data.path, directory)
  const test = data.test
  if (typeof test !== 'string' || (test !== 'none' && !info.tests.some((t) => t.id === test)))
    throw new LocalTaskError('Choose an available test runner from the list.')
  if (data.owners === undefined) return { path: info.path, test }
  const entries = Object.entries(object(data.owners))
  if (
    !entries.length ||
    entries.length > 32 ||
    entries.some(([file, id]) => !writable(file) || !crew.some((a) => a.id === id && a.rank === 'worker'))
  )
    throw new LocalTaskError('Choose a valid specialist for each editable file.')
  return { path: info.path, test, owners: Object.fromEntries(entries) as Record<string, string> }
}

// Copy installed modules only for package scripts. Recreate internal pnpm links inside the copy.
async function copyModules(work: Workspace, signal: AbortSignal) {
  const source = join(work.root, 'node_modules'),
    dest = join(work.folder, 'node_modules')
  if (!existsSync(source)) return
  if (!lstatSync(source).isDirectory()) throw new LocalTaskError('Linked dependency folders are excluded.')
  const links: { path: string; target: string }[] = []
  let bytes = 0,
    count = 0
  await cp(source, dest, {
    recursive: true,
    filter: async (src, path) => {
      signal.throwIfAborted()
      if (++count > 70000) throw new LocalTaskError('Too many dependencies to copy.')
      const info = lstatSync(src)
      if (info.isSymbolicLink()) {
        const target = await realpath(src)
        if (contains(source, target) && lstatSync(target).isDirectory())
          links.push({ path, target: join(dest, relative(source, target)) })
        return false
      }
      if (!info.isFile()) return info.isDirectory()
      bytes += info.size
      if (bytes > 512 * 1024 * 1024) throw new LocalTaskError('Installed dependencies exceed 512 MiB.')
      return true
    },
  })
  for (const link of links) await symlink(link.target, link.path, win ? 'junction' : 'dir')
}
function command(id: Runner, work: Workspace) {
  const exe = (tool: 'python' | 'go' | 'cargo') => {
    const path = binary(tool)
    if (!path) throw new LocalTaskError('Test runtime is missing.')
    return path
  }
  switch (id) {
    case 'node':
      return [
        process.execPath,
        '--permission',
        '--allow-fs-read=' + work.scratch,
        '--allow-fs-write=' + work.scratch,
        '--test',
        '--test-isolation=none',
        '--test-reporter=tap',
      ]
    case 'npmBuild':
    case 'pnpmBuild':
    case 'pnpm':
    case 'npm': {
      const tool = id.startsWith('pnpm') ? 'pnpm' : 'npm'
      const cli = packageTool(tool)
      const args = id.endsWith('Build') ? ['run', 'build'] : ['test']
      if (cli) return [process.execPath, cli, ...args]
      if (win) throw new LocalTaskError('Package runner unavailable.')
      return [tool, ...args]
    }
    case 'pytest':
      return [exe('python'), '-m', 'pytest', '-q']
    case 'unittest':
      return [exe('python'), '-m', 'unittest', 'discover']
    case 'go':
      return [exe('go'), 'test', './...']
    case 'cargo':
      return [exe('cargo'), 'test', '--offline']
  }
}

function execute(work: Workspace, id: Runner, signal: AbortSignal, report: (s: string) => void) {
  const [program, ...args] = command(id, work)
  const { env } = invocation('Codex', work.scratch)
  const npm = { offline: 'true', update_notifier: 'false', manage_package_manager_versions: 'false' }
  for (const [key, value] of Object.entries(npm)) {
    env['npm_config_' + key] = value
    env['pnpm_config_' + key] = value
  }
  env.pnpm_config_verify_deps_before_run = 'false'
  Object.assign(env, {
    CI: 'true',
    GOPROXY: 'off',
    TMPDIR: work.scratch,
  })
  return new Promise<TestResult>((resolve) => {
    const child = spawn(program, args, {
      cwd: work.folder,
      env,
      windowsHide: true,
      detached: !win,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let timedOut = false
    function stop() {
      if (!child.pid || child.exitCode !== null) return
      if (win)
        execFile(
          join(system, 'taskkill.exe'),
          ['/pid', String(child.pid), '/t', '/f'],
          { windowsHide: true },
          (err) => {
            if (err) child.kill()
          },
        )
      else {
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill()
        }
      }
    }
    const timeout = setTimeout(() => {
      timedOut = true
      stop()
    }, 120000)
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()
    let tail = '',
      completed = 0,
      failures = 0
    let pending = ''
    const start = Date.now()
    const consume = (line: string) => {
      const text = stripVTControlCharacters(line)
      if (/^(not )?ok \d+(?: |$)/.test(text)) {
        completed++
        if (text.startsWith('not ')) failures++
        if (completed <= 4 || (completed <= 500 && completed % 50 === 0))
          report(
            completed +
              (completed === 1 ? ' test case' : ' test cases') +
              ' completed · ' +
              failures +
              ' failed',
          )
      }
    }
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => {
        tail = (tail + chunk).slice(-12000)
        const lines = (pending + chunk).split('\n')
        pending = (lines.pop() ?? '').slice(-2048)
        for (const line of lines) consume(line)
      })
    }
    let failedStart = false
    child.on('error', () => {
      failedStart = true
    })
    child.on('close', (code) => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', stop)
      const output = stripVTControlCharacters(tail)
      const label = labels[id]
      const duration = ((Date.now() - start) / 1000).toFixed(1) + 's'
      const tests = output.match(/^(?:#|ℹ) tests (\d+)|Ran (\d+) tests? in|(\d+) passed\b/m)
      const count = tests ? Number(tests[1] ?? tests[2] ?? tests[3]) : completed
      const failure = output.match(
        /\b(?:ERR_[A-Z_]+|MODULE_NOT_FOUND|AssertionError|SyntaxError|TypeError|ReferenceError|ModuleNotFoundError|ImportError|PermissionError|NameError)\b/,
      )?.[0]
      // Allow only known project paths and line numbers out of a failing test transcript.
      let location = ''
      if (code !== 0) {
        const normalized = output.replaceAll('\\', '/')
        for (const match of normalized.matchAll(/([^\s'"()]+):(\d{1,7}):\d+/g)) {
          const file = match[1].split(work.folder.replaceAll('\\', '/') + '/').at(-1)!
          if (work.current.has(file)) {
            location = ' · ' + file + ':' + match[2]
            break
          }
        }
      }
      if (timedOut || failedStart)
        resolve({
          status: 'error',
          message:
            label +
            (timedOut ? ' timed out after 120 seconds.' : ' could not start. Check installation and PATH.'),
        })
      else if (
        (code === 0 || (id === 'pytest' && code === 5)) &&
        ((tests && count === 0) || /no tests (?:ran|found)|no test files/i.test(output))
      )
        resolve({ status: 'empty', message: label + ' found no tests.' })
      else if (code !== 0)
        resolve({
          status: 'failed',
          message:
            label +
            ' failed' +
            (failure ? ' · ' + failure : '') +
            location +
            ' · exit ' +
            String(code) +
            ' · ' +
            duration,
        })
      else
        resolve({
          status: 'passed',
          message:
            label +
            ' passed' +
            (count ? ' · ' + count + (count === 1 ? ' test' : ' tests') : '') +
            ' · ' +
            duration,
        })
    })
  })
}
export async function runTests(
  work: Workspace,
  test: string,
  signal: AbortSignal,
  report: (s: string) => void,
): Promise<TestResult> {
  if (!Object.hasOwn(labels, test)) throw new LocalTaskError('Unsupported test runner.')
  const id = test as Runner
  report('Running ' + labels[id] + ' in the working copy.')
  try {
    if (id === 'pnpm' || id === 'npm' || id === 'npmBuild' || id === 'pnpmBuild') {
      if (
        !work.base.has('package.json') ||
        JSON.stringify(parse(work.base.get('package.json')!).scripts) !==
          JSON.stringify(parse(work.current.get('package.json')!).scripts)
      )
        throw new LocalTaskError(
          'The package scripts changed or were excluded. Review them before running tests.',
        )
      if (existsSync(join(work.root, 'node_modules'))) {
        report('Copying installed dependencies for the test run.')
        await copyModules(work, signal)
      }
    }
    signal.throwIfAborted()
    return await execute(work, id, signal, report)
  } catch (e) {
    return {
      status: 'error',
      message:
        e instanceof LocalTaskError ? e.message : 'Could not prepare the test runner or its dependencies.',
    }
  }
}
