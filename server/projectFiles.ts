import { isWorkflowFile } from '../src/types/projectWorkflow.ts'
import { randomUUID } from 'node:crypto'
import { isUtf8 } from 'node:buffer'
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { Change, Review } from '../src/types/atlas.ts'
import { LocalTaskError } from './runner.ts'

const ignored =
  /^(?:node_modules|vendor|venv|dist|build|target|coverage|__pycache__|out|binaries|intermediate|saved|deriveddatacache|obj|bin|secrets?|credentials?|private_keys?|id_rsa|id_ed25519|desktop.ini|thumbs.db)$/i
const excluded =
  /(?:^|[._-])(?:env|credentials?|secrets?|tokens?|passwords?|private[-_]?key|keyfile|kubeconfig|auth|keystore)(?:$|[._-])|\.(?:local|pem|key|p12|pfx|jks|crt|der|log|db|sqlite|bak|map|min.js|exe|dll|cmd|bat|com|lnk|url|ps1|reg|scr|vbs)$/i
const immutable =
  /^(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|Cargo\.lock|poetry\.lock|AGENTS\.md|CLAUDE\.md|GEMINI\.md|opencode\.jsonc?)$/i
const sensitive =
  /-----BEGIN [\w ]*PRIVATE KEY-----|\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|AKIA[A-Z0-9]{16})\b|(?:api[_-]?key|password|access[_-]?token|client[_-]?secret|auth[_-]?token|secret[_-]?key)["']?\s*[:=]\s*["'][^"'\r\n]{6,}["']/i
const fileLimit = 160 * 1024

export function contains(root: string, path: string) {
  const rel = relative(root, path)
  return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
}

export function projectRoot(value: unknown, privateDir?: string) {
  if (
    typeof value === 'string' &&
    value.length < 2048 &&
    isAbsolute(value) &&
    !value.includes('\0') &&
    (process.platform !== 'win32' || /^[a-z]:[\\/][^:]+$/i.test(value))
  ) {
    try {
      const root = realpathSync.native(value)
      if (
        lstatSync(root).isDirectory() &&
        dirname(root) !== root &&
        relative(homedir(), root) !== '' &&
        !root
          .split(sep)
          .some((p) =>
            /^(?:\.git|\.ssh|\.aws|\.codex|\.claude|\.opencode|\.gnupg|\.azure|\.kube|\.config|\.npmrc|\.env)$/i.test(
              p,
            ),
          ) &&
        !contains(root, tmpdir()) &&
        (!privateDir || (!contains(root, privateDir) && !contains(privateDir, root)))
      )
        return root
    } catch {
      /* Show the same actionable message for missing or unreadable directories. */
    }
  }
  throw new LocalTaskError(
    'Choose a local project folder using its full path. Drives, your home and office data folders are excluded.',
  )
}

function validPart(name: string) {
  return (
    !!name &&
    name.length <= 180 &&
    !/^[. ]|[. ]$|[<>:"/\\|?*~\p{Cc}\p{Cf}]|^(?:con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/iu.test(
      name,
    ) &&
    !ignored.test(name) &&
    !excluded.test(name)
  )
}
export function writable(path: string) {
  return path.length <= 420 && path.split('/').every(validPart) && !immutable.test(basename(path)) && !isWorkflowFile(path)
}

export interface Workspace {
  root: string
  scratch: string
  folder: string
  base: Map<string, string>
  current: Map<string, string>
}
export async function snapshot(root: string, signal: AbortSignal): Promise<Workspace> {
  const scratch = await mkdtemp(join(tmpdir(), 'atlas-work-'))
  const folder = join(scratch, 'project')
  const base = new Map<string, string>()
  let bytes = 0,
    entries = 0
  async function copy(dir: string) {
    signal.throwIfAborted()
    const source = join(root, dir)
    if (realpathSync.native(source) !== source)
      throw new LocalTaskError('A project folder changed while copying. Retry the task.')
    await mkdir(join(folder, dir), { recursive: true })
    for (const item of await readdir(source, { withFileTypes: true })) {
      signal.throwIfAborted()
      if (++entries > 16000 || dir.split('/').length > 32)
        throw new LocalTaskError('Too many paths. Choose a smaller project folder.')
      const path = dir ? dir + '/' + item.name : item.name
      if (isWorkflowFile(path) || !validPart(item.name) || path.length > 420 || item.isSymbolicLink()) continue
      if (item.isDirectory()) {
        await copy(path)
        continue
      }
      if (!item.isFile()) continue
      const file = join(root, path)
      const meta = await lstat(file)
      if (!meta.isFile() || meta.nlink !== 1 || meta.size > fileLimit || realpathSync.native(file) !== file) continue
      const data = await readFile(file)
      if (!isUtf8(data) || data.includes(0) || sensitive.test(data.toString())) continue
      bytes += data.length
      if (bytes > 32 * 1024 * 1024 || base.size >= 6000)
        throw new LocalTaskError('This project exceeds 6,000 text files or 32 MiB. Choose a smaller folder.')
      base.set(path, data.toString())
      await writeFile(join(folder, path), data, { mode: meta.mode & 0o777, flag: 'wx' })
    }
  }
  try {
    await copy('')
    return { root, folder, scratch, base, current: new Map(base) }
  } catch (error) {
    await cleanup(scratch)
    if (error instanceof LocalTaskError) throw error
    throw new LocalTaskError('Could not copy the project. Check read access and retry with a smaller folder.')
  }
}
export async function cleanup(scratch: string) {
  await rm(scratch, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
}
export function changed(base: Map<string, string>, current: Map<string, string>): Change[] {
  const files: Change[] = []
  for (const [path, after] of current) {
    const before = base.get(path) ?? null
    if (before !== after) files.push({ path, before, after })
  }
  return files
}

export function validateChange(path: string, after: string) {
  if (
    !writable(path) ||
    after.includes('\0') ||
    Buffer.byteLength(after) > fileLimit ||
    sensitive.test(after) ||
    Buffer.from(after).toString() !== after
  )
    throw new LocalTaskError(
      'Edits must use safe, relative UTF-8 project files up to 160 KiB without credentials.',
    )
}

// Walk every ancestor again on approval. Never follow a link installed after the snapshot.
export function verify(root: string, path: string, before: string | null) {
  const conflict = new LocalTaskError(
    'Conflict in ' +
      path +
      '. The project changed or the path is excluded. Start a fresh task to use your latest files.',
  )
  if (!writable(path)) throw conflict
  let cursor = root
  const parts = path.split('/')
  for (let i = 0; i < parts.length; i++) {
    cursor = join(cursor, parts[i])
    const info = lstatSync(cursor, { throwIfNoEntry: false })
    if (!info) {
      if (before === null) return
      throw conflict
    }
    if (info.isSymbolicLink() || realpathSync.native(cursor) !== cursor) throw conflict
    if (i < parts.length - 1) {
      if (!info.isDirectory()) throw conflict
      continue
    }
    if (
      before === null ||
      !info.isFile() || info.nlink !== 1 ||
      info.size !== Buffer.byteLength(before) ||
      !readFileSync(cursor).equals(Buffer.from(before))
    )
      throw conflict
    return info.mode & 0o777
  }
}

export function applyReview(review: Review) {
  const root = projectRoot(review.path)
  if (root !== review.path) throw new LocalTaskError('The project folder has moved. Start a fresh task.')
  const staged: { file: string; temp: string; change: Change; mode?: number }[] = []
  const dirs: string[] = []
  let written = 0
  try {
    for (const { path, before, after } of review.files) {
      validateChange(path, after)
      verify(root, path, before)
    }
    for (const change of review.files) {
      const { path, before, after } = change
      const file = join(root, path)
      const mode = verify(root, path, before)
      const created = mkdirSync(dirname(file), { recursive: true })
      if (created) for (let d = dirname(file); contains(created, d); d = dirname(d)) dirs.push(d)
      const temp = join(dirname(file), '.atlas-' + randomUUID())
      writeFileSync(temp, after, { flag: 'wx', mode: mode ?? 0o644 })
      staged.push({ file, temp, change, mode })
    }
    for (const { file, temp, change } of staged) {
      verify(root, change.path, change.before)
      renameSync(temp, file)
      written++
    }
  } catch (e) {
    let incomplete = false
    for (const { file, temp, change, mode } of staged.slice(0, written).reverse()) {
      try {
        verify(root, change.path, change.after)
        if (change.before === null) unlinkSync(file)
        else {
          writeFileSync(temp, change.before, { flag: 'wx', mode })
          renameSync(temp, file)
        }
      } catch {
        incomplete = true
      }
    }
    for (const { temp } of staged) {
      try {
        unlinkSync(temp)
      } catch {}
    }
    for (const dir of dirs) {
      try {
        rmdirSync(dir)
      } catch {}
    }
    if (incomplete)
      throw new LocalTaskError('Rollback incomplete. Inspect the affected project files before continuing.')
    if (e instanceof LocalTaskError) throw e
    throw new LocalTaskError(
      'Could not apply the changes. Check project access and close programs locking the files.',
    )
  }
}
