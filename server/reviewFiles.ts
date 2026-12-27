import { constants } from 'node:fs'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ProjectReview } from '../src/types/review.ts'
import { contains, writable } from './projectFiles.ts'
import { object, parse, publicField } from './session.ts'
import { LocalTaskError } from './runner.ts'

const hidden =
  /(?:^|[./_-])(?:sessions?|transcripts?|history|access[_-]?keys?|keys?|cookies?|passwd|bearer|npmrc)(?:$|[./_-])/i
const locks = /^(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lock|Cargo\.lock|poetry\.lock)$/
const privateText =
  /(?:password|secret|token|authorization|bearer|private[-_ ]?key|api[-_ ]?key|[a-z][\w+.-]*:\/\/|\b(?:sk-[\w-]{12,}|gh[pousr]_\w{12,}|AKIA[A-Z0-9]{16})\b|\p{Cc}|\p{Cf})/iu

export function reviewPath(path: string) {
  return (writable(path) || locks.test(path)) && !hidden.test(path) && !privateText.test(path)
}

export function label(value: unknown, cap = 90) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (
    typeof value !== 'string' ||
    privateText.test(value) ||
    /(?:prompt|tool[-_ ]?(?:call|arguments)|argv|credentials?)\s*["']?\s*[:=]/i.test(value)
  ) return ''
  return value.trim().slice(0, cap)
}

// Directory walks and metadata reads never follow a project-supplied link.
export async function regular(root: string, relative: string, directory = false) {
  const path = join(root, relative)
  if (!contains(root, path)) return
  try {
    const info = await lstat(path)
    if (!(directory ? info.isDirectory() : info.isFile() && info.nlink === 1)) return
    if ((await realpath(path)) === path) return info
  } catch {
    // Files can move while the user is working.
  }
}

export async function metadata(root: string, path: string, limit = 160 * 1024) {
  const info = await regular(root, path)
  if (!info || info.size > limit) return ''
  const file = await open(join(root, path), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)).catch(() => null)
  if (!file) return ''
  try {
    const opened = await file.stat()
    if (!opened.isFile() || opened.ino !== info.ino || opened.dev !== info.dev || opened.size > limit) return ''
    const bytes = Buffer.alloc(opened.size)
    const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
    return bytes.toString('utf8', 0, bytesRead)
  } finally {
    await file.close()
  }
}

const known: Record<string, string> = {
  'package.json': 'Node.js',
  'tsconfig.json': 'TypeScript',
  'pyproject.toml': 'Python',
  'requirements.txt': 'Python',
  'cargo.toml': 'Rust',
  'go.mod': 'Go',
  'project.godot': 'Godot',
  'cmakelists.txt': 'CMake',
  'pom.xml': 'Maven',
  'build.gradle': 'Gradle',
  dockerfile: 'Docker',
  'projectsettings/projectversion.txt': 'Unity',
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'Yarn',
  'composer.json': 'PHP',
}
const extensions: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript', mjs: 'JavaScript', js: 'JavaScript', jsx: 'JavaScript',
  cpp: 'C++', hpp: 'C++', cxx: 'C++', c: 'C', cs: 'C#', csproj: '.NET',
  py: 'Python', rs: 'Rust', gd: 'GDScript', lua: 'Lua', java: 'Java', kt: 'Kotlin',
  html: 'HTML', css: 'CSS', scss: 'Sass', php: 'PHP', swift: 'Swift', go: 'Go', blend: 'Blender',
}
const frameworks: Record<string, string> = {
  react: 'React', 'react-router': 'React Router', 'react-native': 'React Native', vite: 'Vite',
  three: 'Three.js', '@angular/core': 'Angular', vue: 'Vue', next: 'Next.js', svelte: 'Svelte',
  tailwindcss: 'Tailwind CSS', express: 'Express', electron: 'Electron', typescript: 'TypeScript',
  eslint: 'ESLint', jest: 'Jest', vitest: 'Vitest', '@playwright/test': 'Playwright',
}

type Plugin = ProjectReview['plugins'][number]

// Read declarations in the selected project only. Never resolve environment
// substitutions or return commands, arguments, endpoints or authentication.
async function mcpDeclarations(root: string, plugins: Map<string, Plugin>, notes: string[]) {
  for (const path of ['.mcp.json', 'opencode.json', 'opencode.jsonc']) {
    const raw = await metadata(root, path)
    if (!raw) continue
    let config
    try { config = object(JSON.parse(raw.replace(/^\uFEFF/, ''))) }
    catch {
      notes.push(path + ' was skipped. MCP discovery supports strict JSON only.')
      continue
    }
    const mcp = object(config.mcp)
    const servers = path === '.mcp.json' ? object(config.mcpServers) : object(mcp.servers ?? mcp)
    for (const [name, value] of Object.entries(servers)) {
      if (plugins.size >= 120) return
      if (!publicField(name, /^[a-z\d][\w.-]*$/i, 80)) continue
      const entry = object(value)
      if (!('command' in entry || 'url' in entry || 'enabled' in entry || 'disabled' in entry)) continue
      const enabled = typeof entry.enabled === 'boolean' ? entry.enabled :
        typeof entry.disabled === 'boolean' ? !entry.disabled : undefined
      plugins.set('mcp:' + path + ':' + name, { name, path, kind: 'MCP server', enabled })
    }
  }
}

function addDependency(name: string, version: unknown, stack: Set<string>, plugins: Map<string, Plugin>) {
  if (Object.hasOwn(frameworks, name)) stack.add(frameworks[name])
  if (!/(?:^|[-/])plugin(?:-|$)/i.test(name) || !/^[@a-z\d_./-]{1,96}$/i.test(name) || !label(name)) return
  const v = typeof version === 'string' && /^[~^<>=*\d.a-z -]{1,32}$/i.test(version) ? version : undefined
  if (plugins.size < 120) plugins.set('npm:' + name, { name, version: v, path: 'package.json' })
}

function unreal(path: string, data: Record<string, unknown>, stack: Set<string>, plugins: Map<string, Plugin>) {
  const version = label(data.EngineAssociation)
  stack.add(/^[45](?:\.\d+){0,2}$/.test(version) ? 'Unreal Engine ' + version : 'Unreal Engine')
  if (Array.isArray(data.Modules) && data.Modules.length > 0) stack.add('C++')
  if (/\.uplugin$/i.test(path)) {
    const id = basename(path).replace(/\.uplugin$/i, '')
    const key = id.toLowerCase()
    const prior = plugins.get(key)
    if (prior || plugins.size < 120)
      plugins.set(key, {
        name: label(data.FriendlyName) || id,
        version: label(data.VersionName ?? data.Version) || undefined,
        path,
        enabled: prior?.enabled,
      })
  } else if (Array.isArray(data.Plugins)) {
    for (const entry of data.Plugins) {
      const ref = object(entry)
      const name = label(ref.Name)
      if (!/^[\w.-]+$/.test(name)) continue
      const key = name.toLowerCase()
      if (plugins.has(key) || plugins.size < 120)
        plugins.set(key, {
          ...(plugins.get(key) ?? { name, path }),
          enabled: typeof ref.Enabled === 'boolean' ? ref.Enabled : undefined,
        })
    }
  }
}

function priority(path: string) {
  if (/^plugins(?:\/|$)/i.test(path)) return 0
  if (/^(?:source|src|config)(?:\/|$)/i.test(path)) return 1
  return 2
}

export async function projectFiles(root: string) {
  const tree: ProjectReview['tree'] = []
  const locations: ProjectReview['locations'] = []
  const stack = new Set<string>()
  const plugins = new Map<string, Plugin>()
  const notes: string[] = []
  const dirs = ['']
  let truncated = false
  let seen = 0
  let descriptors = 0
  let folderCount = 1
  const pkg = parse(await metadata(root, 'package.json'))
  if (Object.keys(pkg).length) {
    stack.add('Node.js')
    for (const field of ['dependencies', 'devDependencies'])
      for (const [key, version] of Object.entries(object(pkg[field]))) addDependency(key, version, stack, plugins)
  }

  await mcpDeclarations(root, plugins, notes)
  // Prefer source and plugin manifests over large UE Content folders. Never
  // open arbitrary source files, build artifacts or binary assets for the tree.
  while (dirs.length) {
    const dir = dirs.shift()!
    if (!(await regular(root, dir, true))) continue
    const children: ProjectReview['tree'] = []
    try {
      const handle = await opendir(join(root, dir))
      for await (const entry of handle) {
        if (++seen > 12000 || children.length + tree.length >= 1600) {
          truncated = true
          break
        }
        const path = dir ? dir + '/' + entry.name : entry.name
        if ((!entry.isFile() && !entry.isDirectory()) || !reviewPath(path)) continue
        children.push({ path, kind: entry.isDirectory() ? 'directory' : 'file' })
      }
    } catch {
      if (!dir) throw new LocalTaskError('Could not read the project folder.')
      if (!notes.length) notes.push('Some folders were inaccessible.')
    }
    children.sort(
      (a, b) => a.kind.localeCompare(b.kind) || priority(a.path) - priority(b.path) || a.path.localeCompare(b.path),
    )
    for (const child of children) {
      const { path, kind } = child
      tree.push(child)
      if (kind === 'directory') {
        if (!dir && locations.length < 30) locations.push({ label: basename(path), path })
        if (path.split('/').length <= 9 && ++folderCount <= 400) dirs.push(path)
        else truncated = true
        continue
      }
      const key = path.toLowerCase()
      const name = basename(key)
      const ext = name.split('.').pop()!
      if (Object.hasOwn(known, key)) stack.add(known[key])
      else if (Object.hasOwn(known, name)) stack.add(known[name])
      if (Object.hasOwn(extensions, ext)) stack.add(extensions[ext])
      if (ext === 'uproject' || ext === 'uplugin') {
        if (++descriptors <= 80)
          unreal(path, parse((await metadata(root, path)).replace(/^\uFEFF/, '')), stack, plugins)
        else truncated = true
      }
    }
    if (tree.length >= 1600 || seen > 12000) {
      truncated = true
      break
    }
    // Inspect the plugin subtree before entering a potentially huge asset directory.
    if (priority(dir) < 2 || !dir) dirs.sort((a, b) => priority(a) - priority(b))
  }
  if (plugins.size >= 120) truncated = true
  if (truncated) notes.push('Showing a bounded project preview. Large or deeply nested folders may be incomplete.')
  if ([...stack].some((s) => s.startsWith('Unreal Engine '))) stack.delete('Unreal Engine')
  return {
    path: root,
    name: basename(root),
    stack: [...stack],
    tree,
    locations,
    plugins: [...plugins.values()],
    truncated,
    notes,
  }
}
