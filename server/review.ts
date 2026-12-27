import { createHash, randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import type { ProjectReview, TerminalResult } from '../src/types/review.ts'
import { cleanup, projectRoot, snapshot } from './projectFiles.ts'
import { buildCommands, inspectProject, runTests } from './projectTests.ts'
import { metadata, projectFiles } from './reviewFiles.ts'
import { gitCommands, gitOutput, repository } from './reviewGit.ts'
import { LocalTaskError } from './runner.ts'
import { object, parse, type RecordData } from './session.ts'

interface Selection {
  path: string
  directory: string
  commands: Map<string, string>
  manifest: string
  expires: number
}

interface CommandOutput {
  output: string
  truncated: boolean
  exitCode?: number
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
async function identity(root: string) {
  const info = await lstat(root, { bigint: true })
  return info.dev + ':' + info.ino
}

async function listing(root: string, command: string) {
  if (command === 'pwd') return { output: root, truncated: false }
  const { tree, truncated } = await projectFiles(root)
  const lines = tree
    .filter((item) => command === 'tree' || !item.path.includes('/'))
    .map((item) => item.path + (item.kind === 'directory' ? '/' : ''))
  return { output: lines.join('\n') || 'No visible files.', truncated }
}

async function checkProject(root: string, runner: string, manifest: string, signal: AbortSignal) {
  const copy = await snapshot(root, signal)
  try {
    if (digest(copy.base.get('package.json') ?? '') !== manifest && /^(npm|pnpm)/.test(runner))
      throw new LocalTaskError('Package scripts changed or were excluded. Refresh the review first.')
    const output: string[] = []
    const result = await runTests(copy, runner, signal, (line) => output.push(line))
    output.push(result.message)
    return {
      output: output.join('\n'),
      exitCode: result.status === 'passed' ? 0 : 1,
      truncated: false,
    }
  } finally {
    await cleanup(copy.scratch)
  }
}

// Selections live only in this API instance. A confirmation from one project
// cannot be reused to run another project's scripts, or a modified manifest.
export class HumanReview {
  private selections = new Map<string, Selection>()
  private busy = false

  async overview(path: unknown, privateDir: string): Promise<ProjectReview> {
    const project = inspectProject(path, privateDir)
    const root = project.path
    const [files, git, manifest, directory] = await Promise.all([
      projectFiles(root),
      repository(root),
      metadata(root, 'package.json'),
      identity(root),
    ])
    const allowed = new Map<string, string>()
    for (const name of ['pwd', 'ls', 'tree']) allowed.set(name, '')
    if (git.repository) for (const name of gitCommands) allowed.set(name, '')
    for (const test of project.tests) allowed.set(test.label, test.id)
    const { build } = object(parse(manifest).scripts)
    if (typeof build === 'string' && build.trim())
      for (const item of buildCommands()) allowed.set(item.label, item.id)
    const grant = randomUUID()
    const now = Date.now()
    for (const [key, entry] of this.selections) {
      if (entry.expires < now || this.selections.size >= 64) this.selections.delete(key)
    }
    this.selections.set(grant, {
      path: root,
      directory,
      commands: allowed,
      manifest: digest(manifest),
      expires: now + 4 * 3_600_000,
    })
    if (git.note) files.notes.push(git.note)
    if (git.truncated) files.notes.push('Some Git entries were private or exceeded the preview limit.')
    return {
      ...files,
      token: grant,
      repository: git.repository,
      truncated: files.truncated || git.truncated,
      commands: Array.from(allowed, ([command, runner]) => ({ command, runsCode: !!runner })),
    }
  }

  async terminal(data: RecordData, privateDir: string, signal: AbortSignal): Promise<TerminalResult> {
    const start = Date.now()
    const selection = typeof data.token === 'string' ? this.selections.get(data.token) : undefined
    if (!selection || selection.expires <= start || selection.path !== data.path)
      throw new LocalTaskError('Refresh the project review before running a command.')
    const { command } = data
    if (data.confirmed !== 'true') throw new LocalTaskError('Confirm this command before running it.')
    if (typeof command !== 'string' || !selection.commands.has(command))
      throw new LocalTaskError('Choose an exact command from the project list.')
    if (this.busy) throw new LocalTaskError('Wait for the current project command to finish.')
    this.busy = true
    const timeout = AbortSignal.timeout(120_000)
    try {
      const root = projectRoot(selection.path, privateDir)
      if (root !== selection.path || (await identity(root)) !== selection.directory)
        throw new LocalTaskError('The project folder changed. Refresh the review first.')
      const runner = selection.commands.get(command)!
      const check = AbortSignal.any([timeout, signal])
      check.throwIfAborted()
      const result: CommandOutput = runner
        ? await checkProject(root, runner, selection.manifest, check)
        : command.startsWith('git ')
          ? await gitOutput(root, command)
          : await listing(root, command)
      check.throwIfAborted()
      return {
        command,
        output: result.output.slice(0, 12000),
        exitCode: result.exitCode ?? 0,
        durationMs: Date.now() - start,
        truncated: result.truncated || result.output.length > 12000,
      }
    } catch (error) {
      if (timeout.aborted) throw new LocalTaskError('The command timed out after two minutes.')
      if (error instanceof LocalTaskError) throw error
      throw new LocalTaskError('The command was interrupted or the project folder changed.')
    } finally {
      this.busy = false
    }
  }
}
