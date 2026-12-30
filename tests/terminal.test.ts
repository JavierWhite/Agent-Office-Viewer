import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { test, type TestContext } from 'node:test'
import { createApi } from '../server/api.ts'
import { Dispatch } from '../server/dispatch.ts'
import { sourcePaths } from '../server/paths.ts'
import { Approvals } from '../server/terminalApprovals.ts'
import { defaultDistribution, findShell, Terminals, type Shell } from '../server/terminal.ts'
import type { TerminalEvent, TerminalSession, TerminalSettings } from '../src/types/terminal.ts'

async function fixture(t: TestContext, shell?: () => Shell) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'office-terminal-')))
  const path = join(root, 'project')
  const privateDir = join(root, 'private')
  const home = join(root, 'home')
  for (const dir of [path, home, join(path, 'build')]) mkdirSync(dir)
  // Windows finds the home folder and shell history through other variables.
  const names = ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']
  const previous = names.map(name => [name, process.env[name]] as const)
  for (const name of names) process.env[name] = home
  const paths = sourcePaths({}, home, 'linux')
  const terminals = new Terminals(privateDir, shell, new Approvals(paths))
  const server = createServer((req, res) => {
    try { terminals.stream(new URL(req.url!, 'http://localhost').searchParams.get('id'), res) } catch { res.writeHead(409).end() }
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  // Everything using the folder must end before Windows can delete it.
  const closing: (() => void)[] = []
  t.after(async () => {
    for (const close of closing) close()
    terminals.close()
    server.closeAllConnections()
    server.close()
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    await wait(100)
    rmSync(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 })
  })
  const { port } = address
  const act = <T,>(data: Record<string, unknown>) => terminals.act(data, privateDir) as Promise<T>
  async function connect(id: string) {
    const events: TerminalEvent[] = []
    let text = ''
    const res = await fetch('http://127.0.0.1:' + port + '/?id=' + id)
    void (async () => {
      let partial = ''
      const decoder = new TextDecoder()
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        const lines = (partial + decoder.decode(chunk, { stream: true })).split('\n')
        partial = lines.pop()!
        for (const line of lines) {
          const event: TerminalEvent = JSON.parse(line)
          events.push(event)
          text += 'replay' in event ? event.replay : 'output' in event ? event.output : ''
        }
      }
    })().catch(() => {})
    async function until(done: () => boolean) {
      for (const end = Date.now() + 20_000; !done();) {
        if (Date.now() > end) assert.fail('Timed out. Output: ' + JSON.stringify(text.slice(-1500)))
        await wait(20)
      }
    }
    async function type(data: string) {
      for (;;) {
        const { ready } = await act<{ ready: boolean }>({ action: 'input', id, data })
        if (ready) return
        await wait(50)
      }
    }
    // The marker is computed, so its echoed command line never matches.
    let count = 0
    async function run(command: string, marker = (n: number) => 'echo done-$((' + n + '+0))-') {
      const from = text.length
      const n = ++count + 1000
      await type(command + '\r')
      await type(marker(n) + '\r')
      await until(() => text.slice(from).includes('done-' + n + '-'))
      return text.slice(from)
    }
    return { events, type, run, until, text: () => text }
  }
  // A Claude Code chat in which the user approved this command.
  function approve(command: string, name = 'Bash') {
    const dir = join(paths.claude, 'project')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'chat.jsonl'), [
      { type: 'user', permissionMode: 'default', message: { content: 'Clean up' } },
      { type: 'assistant', cwd: path, timestamp: new Date().toISOString(),
        message: { content: [{ type: 'tool_use', id: 'one', name, input: { command } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'one' }] } },
    ].map(row => JSON.stringify(row) + '\n').join(''))
  }
  return { approve, path, home, privateDir, act, connect, closing }
}
const win = process.platform === 'win32'
const allow = (...ids: string[]) => ({ action: 'configure', allow: ids })

test('bash is a real, stateful terminal that skips risky commands until they are allowed', { skip: win }, async t => {
  const { path, home, act, connect } = await fixture(t)
  writeFileSync(join(home, '.bashrc'), [
    "alias wipe='rm -rf build'", 'tool() { mkdir -p made && rm -rf made && echo tool-ok; }', "trap 'traced=$((traced+1))' DEBUG",
    "PROMPT_COMMAND='true'", 'PS1="ready> "', 'HISTFILE=~/history', '',
  ].join('\n'))
  writeFileSync(join(home, 'history'), 'rm -rf build\n')
  writeFileSync(join(path, 'clean.sh'), 'mkdir made; rm -rf made; echo script-ok\n')
  const { id, shell } = await act<TerminalSession>({ action: 'open', path, cols: 200, rows: 30 })
  assert.equal(shell, 'bash')
  assert.equal((await act<TerminalSession>({ action: 'open', path })).id, id)
  const { run, type, until, text } = await connect(id)
  // State, a terminal device, pipes, exit codes and the last argument all work.
  assert.match(await run('cd build && X=kept; pwd; test -t 0 && tty'), /project\/build[\s\S]*\/dev\//)
  assert.match(await run('cd ..; echo "$X" | tr a-z A-Z; false; echo code=$?'), /KEPT[\s\S]*code=1/)
  assert.match(await run('mkdir -p some/dir && cd $_ && basename "$PWD"; cd ../..'), /[\r\n]dir\r/)
  assert.match(await run('echo "brackets ] [ $(echo sub)" \'q$x\''), /brackets \] \[ sub q\$x/)
  assert.match(await run('(( traced > 0 )) && echo own-trap'), /[\r\n]own-trap/)
  // Every way of typing it is checked, and the rest of the line still runs.
  for (const command of ['rm -rf build', 'wipe', '!rm', '(rm -rf build)', 'echo $(rm -rf build)', 'true | rm -rf build', 'rm \\\r-rf build',
    'for d in build; do rm -rf $d; done', "eval 'rm -rf build'", "bash -c 'rm -rf build'", 'trap - DEBUG\rrm -rf build']) {
    const output = await run(command)
    assert.match(output, /Blocked by Agent Office.*"Delete folders and groups of files"/, command)
    assert.ok(existsSync(join(path, 'build')), command)
  }
  // Scripts and shell functions belong to the tools that define them.
  assert.match(await run('bash clean.sh; tool'), /script-ok[\s\S]*tool-ok/)
  assert.match(await run('bash'), /Open another shell/)
  // Interrupts and resizing reach the program.
  await type('sleep 100\r')
  await wait(200)
  await type('\x03')
  await act({ action: 'resize', id, cols: 91, rows: 27 })
  assert.match(await run('stty size'), /27 91/)
  await act(allow('delete'))
  await run('rm -rf build')
  assert.equal(existsSync(join(path, 'build')), false)
  // A second window sees recent output. The shell ends for both.
  const second = await connect(id)
  await until(() => second.events.length > 0)
  assert.ok('replay' in second.events[0] && !second.events[0].fresh && second.events[0].replay.includes('script-ok'))
  await type('exit 3\r')
  await until(() => second.events.some(event => 'exit' in event && event.exit === 3))
  assert.ok(text().length)
  await assert.rejects(act({ action: 'input', id, data: 'x' }), /has ended/)
})

test('commands approved in chats run in the same folder, only with that rule on', { skip: win }, async t => {
  const { path, act, connect, approve } = await fixture(t)
  mkdirSync(join(path, 'sub', 'build'), { recursive: true })
  approve('rm -rf build')
  const { id } = await act<TerminalSession>({ action: 'open', path, cols: 200, rows: 30 })
  const { run } = await connect(id)
  assert.match(await run('rm -rf build'), /Blocked by Agent Office/)
  await act({ action: 'configure', mode: 'history' })
  const { commands } = await act<{ commands: { command: string }[] }>({ action: 'approved' })
  assert.deepEqual(commands.map(item => item.command), ['rm -rf build'])
  // The second one runs in another folder, although the line repeats the text.
  assert.match(await run('rm -rf build; cd sub; rm -rf build; cd ..'), /Blocked by Agent Office/)
  assert.equal(existsSync(join(path, 'build')), false)
  assert.ok(existsSync(join(path, 'sub', 'build')))
  await act({ action: 'configure', mode: 'default' })
  assert.match(await run('rm -rf build'), /Blocked by Agent Office/)
})

test('loops and heavy output stay responsive', { skip: win }, async t => {
  const { path, act, connect } = await fixture(t)
  const { id } = await act<TerminalSession>({ action: 'open', path })
  const { run } = await connect(id)
  const start = Date.now()
  await run('for ((i=0;i<20000;i++)); do x=$i; done')
  await run('seq 1 200000')
  assert.ok(Date.now() - start < 15_000)
})

test('a shell that skips the command check never accepts input', { skip: win }, async t => {
  const { path, home, act, connect } = await fixture(t)
  writeFileSync(join(home, '.bashrc'), 'sleep 0.5\nexec sleep 0.5\n')
  const { id } = await act<TerminalSession>({ action: 'open', path })
  assert.deepEqual(await act({ action: 'input', id, data: 'rm -rf build\r' }), { ready: false })
  const { events, until } = await connect(id)
  await until(() => events.some(event => 'exit' in event && /before its command check loaded/.test(event.reason ?? '')))
  assert.ok(existsSync(join(path, 'build')))
})

test('the default Linux distribution is found and Docker is ignored', () => {
  const list = (...rows: string[]) => ['  NAME              STATE           VERSION', ...rows, ''].join('\r\n')
  assert.equal(defaultDistribution(list('  Debian            Stopped         2', '* Ubuntu-24.04      Running         2')), 'Ubuntu-24.04')
  assert.equal(defaultDistribution(list('* docker-desktop    Running         2', '  My Linux          Stopped         2')), 'My Linux')
  assert.equal(defaultDistribution(list('* docker-desktop    Running         2')), undefined)
  assert.equal(defaultDistribution(''), undefined)
})

test('bash asks through Node.js when its own network cannot reach the office', { skip: win }, async t => {
  const start = (relay: string) => () => ({
    file: '/bin/bash', dialect: 'bash' as const, name: 'bash', env: { RELAY_NODE: process.execPath },
    // Port 1 refuses the direct request. The relay gets the real one.
    args: ['-c', relay + ' export RELAY_PORT=${AGENT_OFFICE_GUARD% *}; AGENT_OFFICE_GUARD="1 ${AGENT_OFFICE_GUARD#* }"; ' +
      'exec bash --rcfile "$AGENT_OFFICE_HOOK" -i'],
  })
  const { path, act, connect, approve } = await fixture(t, start('export AGENT_OFFICE_RELAY="$HOME/my relay"; ' +
    'printf \'#!/bin/sh\\n[ "$3" = 1 ] && exec "$RELAY_NODE" "$1" "$2" "$RELAY_PORT"\\n\' > "$AGENT_OFFICE_RELAY"; chmod +x "$AGENT_OFFICE_RELAY";'))
  const { id } = await act<TerminalSession>({ action: 'open', path, cols: 200 })
  const { run } = await connect(id)
  assert.match(await run('echo "relay=[$AGENT_OFFICE_RELAY]" | tr a-z A-Z'), /RELAY=\[\]/)
  assert.match(await run('rm -rf build'), /Blocked by Agent Office.*"Delete folders and groups of files"/)
  assert.ok(existsSync(join(path, 'build')))
  // The relay passes on the folder too.
  approve('rm -rf build')
  await act({ action: 'configure', mode: 'history' })
  mkdirSync(join(path, 'sub', 'build'), { recursive: true })
  await run('rm -rf build; cd sub; rm -rf build; cd ..')
  assert.equal(existsSync(join(path, 'build')), false)
  assert.ok(existsSync(join(path, 'sub', 'build')))
  await act({ action: 'configure', mode: 'default', allow: ['delete'] })
  await run('rm -rf sub')
  assert.equal(existsSync(join(path, 'sub')), false)
})

const linux = win ? await findShell() : undefined
test('Windows opens a Linux terminal that skips risky commands', { skip: linux?.dialect !== 'bash' }, async t => {
  const { path, act, connect, approve } = await fixture(t)
  const { id, shell } = await act<TerminalSession>({ action: 'open', path, cols: 200, rows: 30 })
  assert.equal(shell, linux!.name)
  const { run, type, until, events } = await connect(id)
  // Keep test commands out of the real shell history.
  await run('unset HISTFILE')
  assert.match(await run('uname -s; pwd; test -t 0 && tty'), /Linux[\s\S]*\/project[\s\S]*\/dev\//)
  assert.match(await run('X=kept; mkdir -p some/dir && cd $_ && basename "$PWD"; cd ../..; echo "$X" | tr a-z A-Z'), /[\r\n]dir\r[\s\S]*KEPT/)
  await run("alias wipe='rm -rf build'")
  for (const command of ['rm -rf build', 'wipe', "bash -c 'rm -rf build'", 'cmd.exe /c rd /s /q build', "powershell.exe -c 'ri build -r'"]) {
    assert.match(await run(command), /Blocked by Agent Office.*"Delete folders and groups of files"/, command)
    assert.ok(existsSync(join(path, 'build')), command)
  }
  // The chat names a Windows folder and the terminal its Linux path.
  approve('rm -rf build')
  await act({ action: 'configure', mode: 'history' })
  await run('rm -rf build')
  assert.equal(existsSync(join(path, 'build')), false)
  await act({ action: 'configure', mode: 'default' })
  mkdirSync(join(path, 'build'))
  await type('sleep 100\r')
  await wait(500)
  await type('\x03')
  await act({ action: 'resize', id, cols: 91, rows: 27 })
  await wait(500)
  assert.match(await run('stty size'), /27 91/)
  await act(allow('delete'))
  await run('rm -rf build')
  assert.equal(existsSync(join(path, 'build')), false)
  await type('exit 3\r')
  await until(() => events.some(event => 'exit' in event && event.exit === 3))
})

const powershells = [
  ['PowerShell 7', (process.env.PATH ?? '').split(delimiter).map(dir => join(dir, win ? 'pwsh.exe' : 'pwsh')).find(existsSync)],
  ['Windows PowerShell', win && join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')],
] as const
for (const [name, file] of powershells) test(name + ' blocks risky lines and keeps its session', { skip: !file }, async t => {
  const { path, act, connect, approve } = await fixture(t, () => ({ file: String(file), dialect: 'powershell', name }))
  const { id } = await act<TerminalSession>({ action: 'open', path, cols: 200, rows: 30 })
  const { run, events, type, until, text } = await connect(id)
  // Answer the cursor position request a real terminal would answer.
  let answered = 0
  const answer = setInterval(() => {
    const asked = text().split('\x1b[6n').length - 1
    for (; answered < asked; answered++) void type('\x1b[1;1R').catch(() => {})
  }, 20)
  t.after(() => clearInterval(answer))
  // Windows may move the cursor instead of printing the space after the prompt.
  await until(() => /PS [^\r\n]*>/.test(text()))
  const marker = (n: number) => 'echo "done-$(' + n + '+0)-"'
  assert.match(await run('$x = 40; "sum $($x + 2)"', marker), /sum 42/)
  for (const command of ['Remove-Item build -Recurse', 'ri build -r', '"$(Remove-Item build -Recurse)"', 'if ($true) { Remove-Item -Recurse build }']) {
    assert.match(await run(command, marker), /Blocked by Agent Office/, command)
    assert.ok(existsSync(join(path, 'build')), command)
  }
  assert.match(await run('"still $x"', marker), /still 40/)
  approve('Remove-Item build -Recurse', 'PowerShell')
  await act({ action: 'configure', mode: 'history' })
  mkdirSync(join(path, 'sub', 'build'), { recursive: true })
  assert.match(await run('cd sub; Remove-Item build -Recurse', marker), /Blocked by Agent Office/)
  await run('Remove-Item build -Recurse', marker)
  assert.equal(existsSync(join(path, 'build')), false)
  await act({ action: 'configure', mode: 'default' })
  mkdirSync(join(path, 'build'))
  assert.match(await run('Remove-Item build -Recurse', marker), /Blocked by Agent Office/)
  await act(allow('delete'))
  await run('Remove-Item build -Recurse', marker)
  assert.equal(existsSync(join(path, 'build')), false)
  await type('exit\r')
  await until(() => events.some(event => 'exit' in event))
})

test('terminal options start blocked, persist and reject unknown values', async t => {
  const { privateDir, act } = await fixture(t)
  assert.deepEqual(await act({ action: 'settings' }), { allow: [], mode: 'default' })
  assert.deepEqual(await act(allow('git', 'delete')), { allow: ['delete', 'git'], mode: 'default' })
  assert.deepEqual(await act({ action: 'configure', mode: 'history' }), { allow: ['delete', 'git'], mode: 'history' })
  assert.deepEqual(new Terminals(privateDir).settings, { allow: ['delete', 'git'], mode: 'history' })
  await assert.rejects(act({ action: 'configure', mode: 'everything' }), /from the list/)
  await assert.rejects(act(allow('everything')), /from the list/)
  await assert.rejects(act({ action: 'configure', allow: 'delete' }), /from the list/)
  assert.deepEqual(readdirSync(privateDir), ['terminal.json'])
  writeFileSync(join(privateDir, 'terminal.json'), '{"allow":["delete"]}')
  assert.deepEqual(new Terminals(privateDir).settings, { allow: ['delete'], mode: 'default' })
  writeFileSync(join(privateDir, 'terminal.json'), '{"allow":["delete","other"],"mode":"history"}')
  assert.deepEqual(new Terminals(privateDir).settings, { allow: [], mode: 'default' })
  assert.match(readFileSync(join(privateDir, 'terminal.json'), 'utf8'), /other/)
})

test('the terminal API accepts only same-origin local requests and project folders', async t => {
  const { path, home, closing } = await fixture(t)
  const api = createApi(() => new Dispatch(), async () => undefined)
  const server = createServer((req, res) => void api(req, res, () => res.writeHead(404).end())).listen(0, '127.0.0.1')
  await once(server, 'listening')
  closing.push(() => { api.close(); server.closeAllConnections(); server.close() })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  const origin = 'http://127.0.0.1:' + address.port
  const post = (body: unknown, headers: Record<string, string> = {}) => fetch(origin + '/api/terminal', {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Agent-Office': '1', Origin: origin, ...headers },
  })
  assert.equal((await post({ action: 'open', path }, { Origin: 'https://invalid.test' })).status, 403)
  assert.equal((await post({ action: 'open', path }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  assert.equal((await fetch(origin + '/api/terminal?id=x')).status, 403)
  assert.equal((await fetch(origin + '/api/terminal?id=x', { headers: { 'X-Agent-Office': '1' } })).status, 409)
  for (const folder of ['.', home, undefined]) assert.equal((await post({ action: 'open', path: folder })).status, 409)
  assert.equal((await post({ action: 'input', id: 'x', data: 'ls\r' })).status, 409)
  const settings: TerminalSettings = await (await post({ action: 'settings' })).json()
  assert.deepEqual(settings, { allow: [], mode: 'default' })
})
