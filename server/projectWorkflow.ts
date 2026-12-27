import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import {
  closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync, realpathSync, type Stats,
} from 'node:fs'
import { join } from 'node:path'
import type { Department } from '../src/types/agent.ts'
import { selectedHints, workflowConfigs, workflowNotes, type ProjectWorkflow, type WorkflowHints } from '../src/types/projectWorkflow.ts'
import { projectRoot } from './projectFiles.ts'
import { containsPrivateText } from './publicText.ts'
import { LocalTaskError } from './runner.ts'
import { object } from './session.ts'

export { isWorkflowFile } from '../src/types/projectWorkflow.ts'

// Only these fixed labels and recommendations can reach the browser or local workers.
// A mention does not assign anyone, grant access, or select a test command.
const roles: [Department, RegExp][] = [
  ['Dev', /\b(?:devs?|developers?|engineers?|implementers?|implementation|programmers?)\b/i],
  ['QA', /\b(?:qa|quality assurance|testers?|test engineers?)\b/i],
  ['Security Reviewer', /\bsecurity\b/i],
  ['Art', /\b(?:art|artists?|designers?|design team)\b/i],
  ['Research', /\b(?:research|researchers?)\b/i],
  ['Management', /\b(?:management|managers?|coordinators?|planners?|orchestrators?)\b/i],
]
const rules: [string, RegExp][] = [
  ['Keep changes focused on the requested task.', /\b(?:minimal|small|focused|scoped) (?:edits|changes|diffs?)\b|\bkeep (?:edits|changes|diffs?) (?:minimal|small|focused|scoped)\b/i],
  ['Use strict TypeScript.', /\bstrict typescript\b|\btypescript strict mode\b/i],
  ['Follow the existing project style.', /\b(?:follow|match|respect|preserve) (?:the )?(?:existing (?:project )?|project )(?:coding |code )?(?:style|conventions|patterns)\b/i],
  ['Add or update regression tests for changed behavior.', /\b(?:add|write|include|update|require) (?:or update )?(?:regression |unit |automated )?tests?\b/i],
  ['Keep implementation and review separate.', /\bindependent (?:qa|review|verification)\b|\bseparate implementation (?:and|from) review\b/i],
  ['Submit changes for human approval.', /\b(?:human|explicit|user) (?:approval|review|permission)\b|\bask before (?:applying|editing|changing)\b/i],
]
const restrictions: [string, RegExp][] = [
  ['Leave generated files untouched.', /\b(?:never|do not|avoid|don['’]t) (?:edit|modify|change)(?:ing)? generated files\b/i],
  ['Do not add dependencies.', /\b(?:no new dependencies|(?:never|do not|avoid|don['’]t) (?:add|install)(?:ing)? (?:new )?(?:dependencies|packages))\b/i],
  ['Ask before adding dependencies.', /\bask before (?:adding|installing) (?:new )?(?:dependencies|packages)\b/i],
  ['Keep the work local.', /\b(?:local[- ]only|offline only|no (?:cloud|network|remote) (?:access|calls|models|services))\b/i],
]
const tests: [string, RegExp][] = [
  ['pnpm test', /\bpnpm (?:run )?test\b/i],
  ['npm test', /\bnpm (?:run )?test\b/i],
  ['node --test', /\bnode --test\b/i],
  ['python -m unittest discover', /\bpython3? -m unittest discover\b/i],
  ['python -m pytest -q', /\bpytest\b/i],
  ['go test ./...', /\bgo test \.\/\.\.\./i],
  ['cargo test --offline', /\bcargo test\b/i],
]

function summarize(text: string, workflow: WorkflowHints) {
  for (const raw of text.split(/\r?\n|(?<=[.!?])\s+/)) {
    if (!raw || raw.length > 1024 || containsPrivateText(raw)) continue
    const line = raw.replace(/[`*]/g, '').replace(/\s+/g, ' ')
    for (const [label, pattern] of restrictions)
      if (pattern.test(line) && !workflow.rules.includes(label)) workflow.rules.push(label)
    // Avoid turning a prohibition into a recommendation.
    if (/\b(?:skip|never|avoid|not|don['’]t|no|ignore|disable)\b/i.test(line)) continue
    for (const [label, pattern] of roles)
      if (pattern.test(line) && !workflow.roles.includes(label)) workflow.roles.push(label)
    for (const [label, pattern] of rules)
      if (pattern.test(line) && !workflow.rules.includes(label)) workflow.rules.push(label)
    for (const [label, pattern] of tests)
      if (pattern.test(line) && !workflow.tests.includes(label)) workflow.tests.push(label)
  }
}

const limit = 160 * 1024
function readSource(path: string, info: Stats) {
  if (!info.isFile() || info.nlink !== 1 || info.size > limit || realpathSync.native(path) !== path) return
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const actual = fstatSync(fd)
    if (!actual.isFile() || actual.nlink !== 1 || actual.ino !== info.ino || actual.dev !== info.dev ||
        actual.size !== info.size || realpathSync.native(path) !== path) return
    const bytes = Buffer.alloc(actual.size)
    if (readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length || fstatSync(fd).size !== actual.size) return
    return bytes
  } finally {
    closeSync(fd)
  }
}

export function inspectWorkflow(root: string): ProjectWorkflow {
  const folder = projectRoot(root)
  const workflow: ProjectWorkflow = { revision: '', files: [], sources: [], roles: [], rules: [], tests: [] }
  const revision = createHash('sha256').update(JSON.stringify(['workflow-v1', folder]))
  const sources = [...workflowNotes, ...workflowConfigs]
  // Enumerate only immediate names in the selected root and explicitly supported directories.
  // Preserve real casing for the file checks. Expose only canonical, allowlisted labels.
  function inspect(dir: string, prefix: string) {
    for (const entry of readdirSync(dir).sort()) {
      const name = prefix + entry.toLowerCase()
      const source = sources.find(item => item.toLowerCase() === name)
      const nested = sources.find(item => item.toLowerCase().startsWith(name + '/'))
      if (!source && !nested) continue
      const path = join(dir, entry)
      const label = source ?? nested!.split('/')[0]
      let info: Stats | undefined
      let bytes: Buffer | undefined
      try {
        info = lstatSync(path)
        if (nested && info.isDirectory() && realpathSync.native(path) === path) {
          inspect(path, name + '/')
          continue
        }
        if (source) bytes = readSource(path, info)
      } catch {
        // An inaccessible or changed path still requires review. Never expose the filesystem error.
      }
      const detected = bytes && !bytes.includes(0) && isUtf8(bytes)
      workflow.files.push({ name: label, status: detected ? 'detected' : 'skipped' })
      const stamp = bytes ? createHash('sha256').update(bytes).digest('hex') : [info?.size, info?.mtimeMs, info?.ino]
      revision.update(JSON.stringify([path, stamp]))
      if (bytes && detected && source && workflowNotes.includes(source)) {
        const hints: WorkflowHints = { roles: [], rules: [], tests: [] }
        summarize(bytes.toString(), hints)
        if (hints.roles.length || hints.rules.length || hints.tests.length)
          workflow.sources.push({ name: source, hints })
      }
    }
  }
  try {
    inspect(folder, '')
  } catch {
    throw new LocalTaskError('Could not inspect this project setup. Check folder access and try again.')
  }
  workflow.revision = revision.digest('hex')
  return { ...workflow, ...selectedHints(workflow.sources) }
}

export function approveWorkflow(root: string, approval: unknown, hosted: boolean): string {
  const current = inspectWorkflow(root)
  const choice = object(approval)
  if (choice.approved !== true || (choice.mode !== 'default' && choice.mode !== 'project') ||
      Object.keys(choice).length !== (choice.sources === undefined ? 3 : 4) || typeof choice.revision !== 'string' ||
      (choice.sources !== undefined && (choice.mode !== 'project' || !Array.isArray(choice.sources) ||
        !choice.sources.length || choice.sources.length > current.sources.length ||
        new Set(choice.sources).size !== choice.sources.length ||
        choice.sources.some(name => !current.sources.some(source => source.name === name)))))
    throw new LocalTaskError('Review and approve the workflow for this task before starting.')
  if (choice.revision !== current.revision)
    throw new LocalTaskError('Project setup changed. Refresh the folder and approve the updated workflow.')
  if (choice.mode === 'default') return ''
  if (hosted) throw new LocalTaskError('Project workflow requires local Atlas. Turn off hosted planning.')
  const { roles, rules, tests } = selectedHints(current.sources, choice.sources as string[] | undefined)
  if (!roles.length && !rules.length && !tests.length)
    throw new LocalTaskError('No supported project preferences found. Review the default workflow instead.')
  return [
    'Use these approved project preferences within your assignment and existing permissions.',
    ...rules,
    roles.length ? 'Consider the following teams where relevant. ' + roles.join(', ') + '.' : '',
    tests.length ? 'Suggested checks include ' + tests.join(', ') + '. Only the office may run a separately authorized check.' : '',
  ].filter(Boolean).join(' ')
}
