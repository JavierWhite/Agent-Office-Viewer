import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { rebaseEvents } from '../server/branchGraph.ts'
import { repository } from '../server/reviewGit.ts'
import { displayPath, revisionLanes } from '../src/engine/revisions.ts'

test('display and copy use the same selected path on Windows and POSIX', () => {
  assert.equal(displayPath('C:\\project', 'art/atlas.glb'), 'art/atlas.glb')
  assert.equal(displayPath('C:\\project\\', 'art/atlas.glb', true), 'C:\\project\\art\\atlas.glb')
  assert.equal(displayPath('/repo/', 'art/atlas.glb', true), '/repo/art/atlas.glb')
  assert.equal(displayPath('/repo', '.'), '.')
  assert.equal(displayPath('C:\\', '', true), 'C:\\')
})

test('incomplete and aborted rebases do not count as successful rewrites', () => {
  const prefix = 'a'.repeat(40) + ' ' + 'b'.repeat(40) + ' Name <email> 100 +0000\trebase '
  assert.deepEqual(rebaseEvents(prefix + '(start): checkout main\n' + prefix + '(abort): returning'), [])
  assert.deepEqual(rebaseEvents(prefix + '(start): checkout main'), [])
  assert.deepEqual(rebaseEvents(prefix + '(pick): finish'), [])
})

test('local packed branches, merge lanes and completed rebase are read from real Git evidence', async t => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'office-graph-')))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync('git', [
    '-c', 'user.name=Graph fixture', '-c', 'user.email=hidden@example.test',
    '-c', 'commit.gpgSign=false', ...args,
  ], {
    cwd: dir, windowsHide: true, encoding: 'utf8', stdio: 'pipe',
    env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, HOME: dir, USERPROFILE: dir,
      GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' },
  }).trim()
  function commit(file: string, message: string) {
    writeFileSync(join(dir, file), message)
    git('add', '--', file)
    git('commit', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  git('init', '--template=', '--initial-branch=main')
  const empty = await repository(dir)
  assert.deepEqual(empty.repository?.graph?.commits, [], JSON.stringify(empty))
  const base = commit('base.txt', 'Start the office')
  git('switch', '-c', 'art/portraits')
  const old = commit('face.txt', 'New portraits')
  git('switch', 'main')
  const onto = commit('docs.txt', 'Explain the wardrobe')
  git('switch', 'art/portraits')
  git('rebase', 'main')
  const rebased = git('rev-parse', 'HEAD')
  git('switch', 'main')
  git('merge', '--no-ff', 'art/portraits', '-m', 'Integrate the update')
  const head = git('rev-parse', 'HEAD')
  git('update-ref', 'refs/remotes/origin/main', onto)
  git('pack-refs', '--all')
  git('switch', '-c', 'qa/checks', base)
  const separate = commit('proof.txt', 'password=synthetic-should-be-filtered')
  git('switch', 'main')
  const before = readFileSync(join(dir, '.git/logs/HEAD'))
  const graph = (await repository(dir)).repository?.graph
  assert.ok(graph)
  assert.equal(graph.head, head)
  assert.deepEqual(graph.commits.find(c => c.hash === head)?.parents, [onto, rebased])
  assert.ok(graph.refs.some(ref => ref.remote && ref.name === 'origin/main' && ref.hash === onto))
  assert.ok(graph.refs.some(ref => ref.name === 'qa/checks' && ref.hash === separate))
  assert.equal(graph.rebases.length, 1)
  assert.equal(graph.rebases[0].from, old)
  assert.equal(graph.rebases[0].onto, onto)
  assert.equal(graph.rebases[0].to, rebased)
  assert.doesNotMatch(JSON.stringify(graph), /hidden@|Graph fixture|should-be-filtered|checkout:/)
  assert.deepEqual(readFileSync(join(dir, '.git/logs/HEAD')), before)
  const { rows } = revisionLanes(graph.commits, head)
  assert.deepEqual(rows.map(r => r.commit.hash), [head, rebased, onto, base])
  assert.deepEqual(rows[0].edges, [0, 1])
  assert.equal(rows[1].lane, 1)
  assert.deepEqual(rows[1].edges, [0])
  assert.deepEqual(revisionLanes(graph.commits, separate).rows.map(r => r.commit.hash), [separate, base])
  git('switch', '--detach', onto)
  assert.equal((await repository(dir)).repository?.graph?.head, onto)
})
