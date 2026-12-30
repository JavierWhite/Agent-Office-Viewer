import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { projectOverview } from '../server/review.ts'
import { inspectProject } from '../server/projectTests.ts'
import { loadAttachment, taskProject } from '../src/hooks/projectSetup.ts'

function fixture(t: TestContext) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'office-review-')))
  t.after(() => rmSync(root, { force: true, recursive: true }))
  const path = join(root, 'local project')
  const privateDir = join(root, 'private')
  mkdirSync(path)
  mkdirSync(privateDir)
  const file = (relative: string) => join(path, relative)
  function write(name: string, data: unknown) {
    mkdirSync(dirname(file(name)), { recursive: true })
    writeFileSync(file(name), typeof data === 'string' ? data : JSON.stringify(data))
  }
  const inspect = () => projectOverview(path, privateDir)
  return { root, path, privateDir, file, write, inspect }
}

test('the project MCP inventory returns only public names and declared flags', async t => {
  const { write, inspect } = fixture(t)
  write('.mcp.json', { mcpServers: {
    editor: { command: 'sensitive-program', args: ['sensitive-argument'], env: { KEY: 'sensitive-env' } },
    'sk-Private': { url: 'https://private.test' },
  } })
  write('opencode.jsonc', { mcp: { servers: { office_portraits: { disabled: false, command: ['private-program'] } } } })
  write('opencode.json', { mcp: { local_tools: { enabled: false, url: 'https://private.test' } } })
  const info = await inspect()
  assert.deepEqual(info.plugins.map(p => [p.kind, p.name, p.enabled]), [
    ['MCP server', 'editor', undefined], ['MCP server', 'local_tools', false], ['MCP server', 'office_portraits', true],
  ])
  assert.doesNotMatch(JSON.stringify(info.plugins), /private|sensitive|https|env|args|command/i)
})

test('Unreal and npm plugins with identical names retain separate versions and activation flags', async t => {
  const { write, inspect } = fixture(t)
  write('Orbit.uproject', { Plugins: [{ Name: 'same-plugin', Enabled: false }] })
  write('package.json', { dependencies: { 'same-plugin': '1.2.3' } })
  const { plugins } = await inspect()
  assert.equal(plugins.length, 2)
  assert.equal(plugins.find(p => p.path === 'Orbit.uproject')?.enabled, false)
  assert.deepEqual(plugins.find(p => p.path === 'package.json'),
    { path: 'package.json', name: 'same-plugin', version: '1.2.3' })
})

test('project overview identifies Unreal references, installed plugins and frameworks without reading source', async (t) => {
  const { path, file, write, inspect } = fixture(t)
  write('Orbit.uproject', {
    EngineAssociation: '5.6',
    Plugins: [{ Name: 'Sky', Enabled: true }, { Name: 'Water', Enabled: false }],
  })
  write('Plugins/Sky/Sky.uplugin', { FriendlyName: 'Sky Tools', VersionName: '1.4', Modules: [{}] })
  write('Plugins/Cloud/Cloud.uplugin', { FriendlyName: 'Cloud Studio', Version: 7 })
  write('Source/Orbit/Actor.cpp', 'private-fixture-source')
  write('src/app.tsx', 'private-fixture-source')
  write('package.json', {
    scripts: { build: 'node do-not-execute.cjs' },
    dependencies: { react: '^19', '@vitejs/plugin-react': '^6.0.1', 'example-plugin': 'https://private.test' },
  })
  write('do-not-execute.cjs', "require('node:fs').writeFileSync('started.txt','wrong')")
  write('.env', 'private-fixture-env')
  write('secrets.json', 'private-fixture-secret')
  write('Saved/Logs/session.log', 'private-fixture-transcript')
  write('node_modules/hidden/module.ts', 'private-fixture-source')
  const info = await inspect()
  assert.equal(info.path, path)
  assert.equal(info.repository, undefined)
  assert.equal(existsSync(file('started.txt')), false)
  for (const item of ['Unreal Engine 5.6', 'C++', 'TypeScript', 'React']) assert.ok(info.stack.includes(item))
  assert.ok(info.locations.some((item) => item.path === 'Source'))
  assert.ok(info.tree.some((item) => item.path === 'src/app.tsx' && item.kind === 'file'))
  assert.deepEqual(info.plugins.find((p) => p.name === 'Sky Tools'), {
    name: 'Sky Tools', path: 'Plugins/Sky/Sky.uplugin', version: '1.4', enabled: true,
  })
  assert.equal(info.plugins.find((p) => p.name === 'Water')?.enabled, false)
  assert.equal(info.plugins.find((p) => p.name === '@vitejs/plugin-react')?.version, '^6.0.1')
  assert.doesNotMatch(
    JSON.stringify(info),
    /\.env|private-fixture|private\.test|secrets\.json|node_modules|node do-not-execute/,
  )
})

test('the shared project picker loads a filtered tree and stack, resetting trust on every attachment', async (t) => {
  const { path, privateDir, file, write, inspect } = fixture(t)
  write('src/app.tsx', 'private-fixture-source')
  write('package.json', {
    scripts: { test: 'node never-run.cjs' },
    dependencies: { react: '^19' },
  })
  write('never-run.cjs', "require('node:fs').writeFileSync('started.txt','wrong')")
  write('.env', 'private-fixture-env')
  write('node_modules/library/index.js', 'private-fixture-excluded')
  const calls: string[] = []
  const request = async <T>({ action, path: selected }: Record<string, string>) => {
    calls.push(action)
    if (action === 'pick') return inspectProject(path, privateDir) as T
    assert.equal(selected, path)
    if (action === 'inspect') return inspectProject(selected, privateDir) as T
    assert.equal(action, 'overview')
    return await inspect() as T
  }
  const picked = await loadAttachment(request)
  assert.ok(picked)
  assert.deepEqual(taskProject(picked), { path, test: 'none' })
  assert.ok(picked.tree.some(({ path }) => path === 'src/app.tsx'))
  assert.ok(picked.stack.includes('React') && picked.stack.includes('TypeScript'))
  assert.ok(picked.tests.some(({ id }) => id === 'node'))
  assert.doesNotMatch(JSON.stringify(picked), /private-fixture|\.env|node_modules|token|commands/)
  picked.test = 'node'
  assert.deepEqual(taskProject(picked), { path, test: 'node' })
  write('src/new.ts', 'new')
  const reused = await loadAttachment(request, picked.path)
  assert.ok(reused)
  assert.deepEqual(taskProject(reused), { path, test: 'none' })
  assert.ok(reused.tree.some(({ path }) => path === 'src/new.ts'))
  assert.deepEqual(calls, ['pick', 'overview', 'inspect', 'overview'])
  assert.equal(existsSync(file('started.txt')), false)
})

test('cancelled or changed folder selections never attach another project', async () => {
  const cancelled = await loadAttachment(async <T>({ action }: Record<string, string>) => {
    assert.equal(action, 'pick')
    return null as T
  })
  assert.equal(cancelled, null)
  await assert.rejects(loadAttachment(async <T>({ action }: Record<string, string>) => {
    return { path: action === 'inspect' ? 'expected' : 'other' } as T
  }, 'expected'), /folder changed/)
})

test('linked folders do not enter the tree or plugin list', async (t) => {
  const { privateDir, file, inspect } = fixture(t)
  writeFileSync(join(privateDir, 'Hidden.uplugin'), '{"FriendlyName":"outside-project"}')
  try {
    symlinkSync(privateDir, file('linked'), process.platform === 'win32' ? 'junction' : 'dir')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EPERM') throw err
    return t.skip('This environment does not permit creating test links.')
  }
  assert.doesNotMatch(JSON.stringify(await inspect()), /outside-project|linked/)
})

test('external Git worktrees and object stores are excluded', async (t) => {
  const { privateDir, write, inspect, file } = fixture(t)
  write('.git', 'gitdir: ' + privateDir)
  const linked = await inspect()
  assert.equal(linked.repository, undefined)
  assert.ok(linked.notes.some((n) => n.includes('worktrees')))
  renameSync(file('.git'), file('worktree-note.txt'))
  write('.git/objects/info/alternates', privateDir)
  const shared = await inspect()
  assert.equal(shared.repository, undefined)
  assert.ok(shared.notes.some((n) => n.includes('outside the project')))
})

test('Git reads stay local, ignore project command filters and withhold private paths and diff contents', async (t) => {
  const { path, file, write, inspect } = fixture(t)
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd: path,
    windowsHide: true,
    stdio: 'pipe',
    env: {
      PATH: process.env.PATH,
      SYSTEMROOT: process.env.SYSTEMROOT,
      HOME: path,
      USERPROFILE: path,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_DIR: file('.git'),
      GIT_WORK_TREE: path,
    },
  })
  try {
    git('--version')
  } catch {
    return t.skip('Git is not installed')
  }
  git('init', '--template=', '--initial-branch=main')
  write('src/visible.ts', 'original\n')
  git('add', 'src/visible.ts')
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test',
    'commit', '--no-gpg-sign', '-m', 'Initial revision')
  write('src/visible.ts', 'private-test-content\n')
  write('added.ts', 'addition')
  git('add', 'added.ts')
  write('.env', 'credential')
  write('passwords.json', {})
  write('.gitattributes', '*.ts filter=fixture\n')
  git('config', 'filter.fixture.clean', 'echo filter > filter-ran.txt')
  git('config', 'core.fsmonitor', 'echo fsmonitor > hook-ran.txt')
  const initialIndex = readFileSync(file('.git/index'))
  const info = await inspect()
  assert.ok(info.repository, JSON.stringify(info.notes))
  assert.equal(info.repository.branch, 'main')
  assert.equal(info.repository.history[0]?.subject, 'Initial revision')
  assert.ok(info.repository.changes.some((item) => item.path === 'src/visible.ts' && item.status === 'M'))
  assert.ok(info.repository.changes.some((item) => item.path === 'added.ts' && item.status === 'A'))
  assert.doesNotMatch(JSON.stringify(info), /private-test-content|\.env|passwords\.json/)
  assert.equal(existsSync(file('filter-ran.txt')), false)
  assert.equal(existsSync(file('hook-ran.txt')), false)
  assert.deepEqual(readFileSync(file('.git/index')), initialIndex)
})

test('directory traversal remains bounded', async (t) => {
  const { write, inspect } = fixture(t)
  for (let i = 0; i < 120; i++) write('section-' + i + '-' + 'f'.repeat(106) + '.txt', '')
  write('nested/'.repeat(12) + 'deep.ts', '')
  const info = await inspect()
  assert.equal(info.truncated, true)
  assert.ok(info.tree.every((p) => !p.path.endsWith('deep.ts')))
})
