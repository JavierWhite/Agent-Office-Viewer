import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { sourcePaths } from '../server/paths.ts'
import { Approvals } from '../server/terminalApprovals.ts'
import { plainCommands } from '../server/terminalPolicy.ts'

const day = 86_400_000
const jsonl = (rows: unknown[]) => rows.map(row => JSON.stringify(row) + '\n').join('')
const stamp = (at = Date.now() - 1000) => new Date(at).toISOString()

function fixture(t: TestContext) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'office-approvals-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const project = join(root, 'project')
  mkdirSync(join(project, 'sub'), { recursive: true })
  const paths = sourcePaths({}, root, 'linux')
  function write(path: string, rows: unknown[]) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, jsonl(rows))
    return path
  }
  return {
    windows: new Approvals(paths, 'win32'), project, approvals: new Approvals(paths), write,
    claude: (name: string, rows: unknown[]) => write(join(paths.claude, 'p', name + '.jsonl'), rows),
    codex: (name: string, rows: unknown[]) => write(join(paths.codex, '2026', '12', '01', name + '.jsonl'), rows),
  }
}
let calls = 0
const prompt = (permissionMode: string) => ({ type: 'user', permissionMode, message: { content: 'Clean up' } })
function bash(command: string, cwd: string, result: object | null = {}, name = 'Bash', at?: number) {
  const id = 'call-' + ++calls
  return [
    { type: 'assistant', cwd, timestamp: stamp(at), message: { content: [{ type: 'tool_use', id, name, input: { command } }] } },
    ...result ? [{ type: 'user', cwd, message: { content: [{ type: 'tool_result', tool_use_id: id, ...result }] } }] : [],
  ]
}
const turn = (cwd: string, extra: object = {}) => ({ type: 'turn_context', payload: {
  cwd, approval_policy: 'on-request', approvals_reviewer: 'user', ...extra } })
function exec(args: object, output = 'Wall time: 1 seconds\nProcess exited with code 0\nOutput:\n', name = 'exec_command') {
  const call_id = 'call-' + ++calls
  return [
    { type: 'response_item', timestamp: stamp(), payload: { type: 'function_call', name, call_id,
      arguments: JSON.stringify({ shell: 'bash', sandbox_permissions: 'require_escalated', ...args }) } },
    { type: 'response_item', timestamp: stamp(), payload: { type: 'function_call_output', call_id, output } },
  ]
}

test('Claude Code commands count only when the user was asked and the command ran', async t => {
  const { project, approvals, claude } = fixture(t)
  claude('asked', [
    ...bash('rm -rf unknown-mode', project),
    prompt('default'),
    ...bash('rm -rf build', project), ...bash('rm -rf rejected', project, { is_error: true }), ...bash('rm -rf waiting', project, null),
    ...bash("cd sub && git reset --hard; rm -r 'two words' 2>/dev/null", project), ...bash('Remove-Item out -Recurse', project, {}, 'PowerShell'),
    ...bash('ls', project), ...bash('bash', project), ...bash('rm -rf other', project, {}, 'Read'), ...bash('rm -rf old', project, {}, 'Bash', Date.now() - 91 * day),
  ])
  for (const mode of ['acceptEdits', 'auto', 'bypassPermissions', 'plan', 'dontAsk'])
    claude(mode, [prompt('default'), { type: 'permission-mode', permissionMode: mode }, ...bash('rm -rf ' + mode, project)])
  await approvals.refresh()
  assert.deepEqual(approvals.list.map(item => item.command).sort(),
    ['Remove-Item out -Recurse', 'git reset --hard', 'rm -r "two words"', 'rm -rf build'])
  const has = (text: string, folder = project) => approvals.has(text, 'bash', folder)
  assert.ok(has('rm -rf build'))
  assert.ok(has('rm  -rf "build"'))
  assert.ok(has('git reset --hard', join(project, 'sub')))
  assert.ok(approvals.has('Remove-Item out -Recurse', 'powershell', project))
  // Another folder, another target, more on the line and no known folder.
  for (const [text, folder] of [['rm -rf build', join(project, 'sub')], ['git reset --hard', project], ['rm -rf build', ''],
    ['rm -rf build src', project], ['rm -rf ./build', project], ['cd sub; rm -rf build', project], ['rm -rf build; rm -rf src', project]])
    assert.equal(has(text, folder), false, text)
})

test('Codex commands count only when they were sent to the user and succeeded', async t => {
  const { project, approvals, codex } = fixture(t)
  codex('asked', [
    turn(project), ...exec({ cmd: 'rm -rf build' }), ...exec({ cmd: 'rm -rf nested', workdir: 'sub' }),
    ...exec({ command: 'rm -rf older' }, '{"output":"","metadata":{"exit_code":0}}', 'shell_command'),
    ...exec({ command: ['bash', '-lc', 'rm -rf array'] }, 'Exit code: 0\nWall time: 1 seconds\nOutput:\n', 'shell'),
    ...exec({ cmd: 'rm -rf sandboxed', sandbox_permissions: 'use_default' }),
    ...exec({ cmd: 'rm -rf rejected' }, 'exec command rejected by user'),
    ...exec({ cmd: 'rm -rf failed' }, 'Process exited with code 1\nOutput:\nProcess exited with code 0\n'),
    turn(project, { approval_policy: 'untrusted' }), ...exec({ cmd: 'rm -rf untrusted', sandbox_permissions: undefined }),
    turn(project, { approval_policy: 'never' }), ...exec({ cmd: 'rm -rf never' }),
    turn(project, { approvals_reviewer: 'auto_review' }), ...exec({ cmd: 'rm -rf reviewer' }),
    turn(project, { approvals_reviewer: undefined }), ...exec({ cmd: 'rm -rf unnamed' }),
  ])
  await approvals.refresh()
  assert.deepEqual(approvals.list.map(item => item.command).sort(),
    ['rm -rf array', 'rm -rf build', 'rm -rf nested', 'rm -rf older', 'rm -rf untrusted'])
  assert.ok(approvals.has('rm -rf nested', 'bash', join(project, 'sub')))
})

test('new chat lines are picked up, and removed or old chats stop counting', async t => {
  const { project, approvals, claude } = fixture(t)
  const [call, result] = bash('rm -rf later', project)
  const path = claude('growing', [prompt('default'), ...bash('rm -rf first', project), call])
  const last = JSON.stringify(result) + '\n'
  appendFileSync(path, last.slice(0, 20))
  await approvals.refresh()
  assert.deepEqual(approvals.list.map(item => item.command), ['rm -rf first'])
  appendFileSync(path, last.slice(20))
  await approvals.refresh()
  assert.deepEqual(approvals.list.map(item => item.command).sort(), ['rm -rf first', 'rm -rf later'])
  utimesSync(path, new Date(Date.now() - 91 * day), new Date(Date.now() - 91 * day))
  await approvals.refresh()
  assert.deepEqual(approvals.list, [])
  claude('growing', [prompt('default'), ...bash('rm -rf first', project)])
  await approvals.refresh()
  assert.equal(approvals.list.length, 1)
  rmSync(path)
  await approvals.refresh()
  assert.deepEqual(approvals.list, [])
})

test('lines whose meaning can change are never treated as an approved command', () => {
  for (const text of ['rm -rf $DIR', 'rm -rf *', 'rm -rf ~', 'rm -rf "~"', 'rm -rf a?', 'rm -rf {a,b}', 'ls | xargs rm', 'xargs rm', 'rm -rf $(ls)',
    'rm -rf `ls`', 'rm -rf < x', 'rm -rf a & ls', 'cd x; rm -rf y', 'pushd x; rm -rf y', 'source x; rm -rf y', 'eval "rm -rf x"'])
    assert.deepEqual(plainCommands(text, 'bash'), [], text)
  assert.deepEqual(plainCommands('npm ci && rm -rf dist 2>&1', 'bash'),
    [{ words: ['npm', 'ci'], risks: [] }, { words: ['rm', '-rf', 'dist'], risks: ['delete'] }])
})

test('on Windows, chats match the same folder in the Linux terminal', async t => {
  const { windows, claude, codex } = fixture(t)
  claude('windows', [prompt('default'),
    ...bash('rm -rf build', 'C:\\Projects\\App'), ...bash('cd sub && rm -rf nested', 'C:\\Projects\\App'), ...bash('cd /d/Other && rm -rf moved', 'C:\\Projects'),
    ...bash('rm -rf /tmp/cache', 'C:\\Projects\\App'), ...bash('git clean -fd', 'C:\\home\\me'), ...bash('rm -rf root', 'D:\\')])
  codex('linux', [turn('/home/me/App'), ...exec({ cmd: 'rm -rf dist' }), ...exec({ cmd: 'rm -rf deep', workdir: 'sub' }),
    turn('/mnt/c/Linux'), ...exec({ cmd: 'rm -rf /tmp/linux' })])
  await windows.refresh()
  assert.equal(windows.list.length, 9)
  const has = (text: string, folder: string) => windows.has(text, 'bash', folder)
  for (const [text, folder] of [['rm -rf build', '/mnt/c/Projects/App'], ['rm -rf build', 'c:\\projects\\app'], ['rm -rf nested', '/mnt/c/Projects/App/sub'],
    ['rm -rf moved', '/mnt/d/Other'], ['rm -rf root', '/mnt/d'], ['rm -rf dist', '/home/me/App'], ['rm -rf deep', '/home/me/App/sub'],
    ['rm -rf /tmp/cache', 'C:\\Projects\\App'], ['rm -rf /tmp/linux', '/mnt/c/Linux']])
    assert.ok(has(text, folder), text + ' in ' + folder)
  // A Linux folder is not a Windows folder with the same name, and /tmp is another place there.
  for (const [text, folder] of [['git clean -fd', '/home/me'], ['rm -rf dist', 'C:\\home\\me\\App'], ['rm -rf dist', '/home/me/app'],
    ['rm -rf /tmp/cache', '/mnt/c/Projects/App'], ['rm -rf /tmp/linux', 'C:\\Linux'], ['rm -rf moved', '/d/Other'], ['rm -rf build', '/mnt/c/Projects']])
    assert.equal(has(text, folder), false, text + ' in ' + folder)
})
