import { execFile } from 'node:child_process'
import { access, lstat, mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import type { ProjectReview } from '../src/types/review.ts'
import { cleanup, contains } from './projectFiles.ts'
import { label, metadata, regular, reviewPath } from './reviewFiles.ts'
import { branchGraph } from './branchGraph.ts'
import { LocalTaskError } from './runner.ts'

export const gitCommands = ['git status', 'git log', 'git diff', 'git diff --cached'] as const
type Repo = NonNullable<ProjectReview['repository']>
type Git = (args: string[]) => Promise<{ text: string; truncated: boolean }>

async function executable(root: string) {
  // Never let Windows search the selected project for git.exe.
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const name = join(dir, process.platform === 'win32' ? 'git.exe' : 'git')
    try {
      const path = await realpath(name)
      if (!contains(root, path) && (await lstat(path)).isFile()) return path
    } catch {
      // Keep searching trusted PATH entries.
    }
  }
  throw new LocalTaskError('Git is unavailable on PATH.')
}

const objectId = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
async function readHead(dir: string) {
  const head = (await metadata(dir, 'HEAD', 1024)).trim()
  if (objectId.test(head)) return { branch: 'Detached HEAD · ' + head.slice(0, 8), id: head }
  const ref = head.match(/^ref: (refs\/heads\/([-\w./]+))$/)
  if (!ref || ref[1].includes('..')) throw new LocalTaskError('Could not resolve the local Git branch.')
  let id = (await metadata(dir, ref[1], 128)).trim()
  if (!id) {
    const packed = await metadata(dir, 'packed-refs', 2 * 1024 * 1024)
    const line = packed.split(/\r?\n/).find((line) => line.endsWith(' ' + ref[1]))
    id = line?.split(' ')[0] ?? ''
  }
  if (id && !objectId.test(id)) throw new LocalTaskError('Could not resolve the local Git revision.')
  return { branch: label(ref[2]) || 'Private branch', id }
}

async function exists(path: string) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

// Point Git at a fresh metadata directory containing only the resolved commit.
// It can read the project's object store and index, but never its config,
// hooks, credentials, fsmonitor, external diff drivers or clean filters.
async function localGit<T>(root: string, use: (git: Git, branch: string, head: string) => Promise<T>) {
  const dir = join(root, '.git')
  if (!(await regular(root, '.git', true)))
    throw new LocalTaskError('Select the root of a local Git repository. Linked worktrees are excluded.')
  const objects = join(dir, 'objects')
  const index = join(dir, 'index')
  if (
    !(await regular(dir, 'objects', true)) ||
    ((await exists(index)) && !(await regular(dir, 'index'))) ||
    ((await exists(join(objects, 'pack'))) && !(await regular(objects, 'pack', true))) ||
    (await exists(join(objects, 'info', 'alternates'))) ||
    (await exists(join(objects, 'info', 'http-alternates')))
  ) throw new LocalTaskError('Git metadata points outside the project or is unavailable.')
  const { branch, id } = await readHead(dir)
  const bin = await executable(root)
  const scratch = await mkdtemp(join(tmpdir(), 'office-git-'))
  try {
    await mkdir(join(scratch, 'refs'))
    await writeFile(join(scratch, 'HEAD'), (id || 'ref: refs/heads/unborn') + '\n')
    if (id.length === 64)
      await writeFile(
        join(scratch, 'config'),
        '[core]\nrepositoryformatversion=1\n[extensions]\nobjectformat=sha256\n',
      )
    const env: NodeJS.ProcessEnv = {
      SYSTEMROOT: process.env.SYSTEMROOT,
      HOME: scratch,
      USERPROFILE: scratch,
      XDG_CONFIG_HOME: scratch,
      GIT_DIR: scratch,
      GIT_WORK_TREE: root,
      GIT_INDEX_FILE: index,
      GIT_OBJECT_DIRECTORY: objects,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_NO_LAZY_FETCH: '1',
      GIT_ALLOW_PROTOCOL: '',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_NO_REPLACE_OBJECTS: '1',
      LC_ALL: 'C',
    }
    const git: Git = (args) =>
      new Promise((resolve, reject) => {
        execFile(
          bin,
          ['--no-pager', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=' + scratch, ...args],
          { cwd: scratch, env, windowsHide: true, timeout: 5000, maxBuffer: 256 * 1024, encoding: 'utf8' },
          (err, text) => {
            if (err?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
              resolve({ text: text.slice(0, text.lastIndexOf('\0') + 1), truncated: true })
            else if (err) reject(new LocalTaskError('Git could not read this project within five seconds.'))
            else resolve({ text, truncated: false })
          },
        )
      })
    return await use(git, branch, id)
  } finally {
    await cleanup(scratch)
  }
}

async function status(git: Git) {
  const { text, truncated } = await git([
    'status', '--porcelain=v1', '-z', '--no-renames', '--ignore-submodules=all', '--untracked-files=normal',
  ])
  const changes: Repo['changes'] = []
  let excluded = false
  for (const line of text.split('\0')) {
    if (!line) continue
    const path = line.slice(3).replace(/\/$/, '')
    if (!reviewPath(path)) {
      excluded = true
      continue
    }
    if (changes.length >= 250) return { changes, truncated: true }
    changes.push({ path, status: line.slice(0, 2).trim() })
  }
  return { changes, truncated: truncated || excluded }
}

async function history(git: Git) {
  const { text } = await git([
    'log', '-n', '20', '-z', '--format=%h%x1f%ct%x1f%s', '--no-notes', '--no-show-signature', '--no-decorate',
  ])
  const commits: Repo['history'] = []
  for (const line of text.split('\0')) {
    const [hash, seconds, subject] = line.split('\x1f')
    if (!/^[\da-f]{4,64}$/.test(hash) || !/^\d{1,11}$/.test(seconds)) continue
    commits.push({ hash, at: Number(seconds) * 1000, subject: label(subject, 160) || 'Private commit' })
    if (commits.length === 20) break
  }
  return commits
}

export async function repository(root: string): Promise<{
  repository?: Repo
  truncated: boolean
  note?: string
}> {
  if (!(await exists(join(root, '.git')))) return { truncated: false }
  try {
    return await localGit(root, async (git, branch, head) => {
      const [work, commits, graph] = await Promise.all([
        status(git), head ? history(git) : [], branchGraph(join(root, '.git'), head, git).catch(() => undefined),
      ])
      return { repository: { branch, changes: work.changes, history: commits, graph }, truncated: work.truncated }
    })
  } catch (err) {
    return { truncated: false, note: err instanceof LocalTaskError ? err.message : 'Git metadata unavailable.' }
  }
}

export function gitOutput(root: string, command: string) {
  return localGit(root, async (git, branch, hasHead) => {
    if (command === 'git status') {
      const { changes, truncated } = await status(git)
      const lines = changes.map((item) => item.status + '  ' + item.path)
      return {
        output: 'Branch ' + branch + '\n' + (lines.join('\n') || 'No visible changes.'),
        truncated,
      }
    }
    if (command === 'git log') {
      const commits = hasHead ? await history(git) : []
      return {
        output: commits.map((item) => item.hash + '  ' + item.subject).join('\n') || 'No commits yet.',
        truncated: false,
      }
    }
    if (command !== 'git diff' && command !== 'git diff --cached')
      throw new LocalTaskError('Choose a supported Git command.')
    const staged = command === 'git diff --cached'
    const diff = await git([
      'diff', '--no-ext-diff', '--no-textconv', '--ignore-submodules=all',
      '--numstat', '-z', '--no-renames', ...(staged ? ['--cached'] : []),
    ])
    const lines: string[] = []
    for (const line of diff.text.split('\0')) {
      if (!line) continue
      const [added, removed, path] = line.split('\t')
      if (path && reviewPath(path) && /^[\d-]+$/.test(added) && /^[\d-]+$/.test(removed))
        lines.push((added === '-' ? 'binary' : '+' + added + '  -' + removed) + '  ' + path)
      else diff.truncated = true
    }
    return {
      output: 'File statistics\n' + (lines.join('\n') || 'No visible differences.'),
      truncated: diff.truncated,
    }
  })
}
