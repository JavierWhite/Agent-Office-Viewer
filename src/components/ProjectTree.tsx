import { useMemo, useState } from 'react'
import type { ProjectReview } from '../types/review'
import { Icon } from './Icon'
import { ReviewPath } from './ReviewPath'

type Entry = { path: string; children?: Map<string, Entry> }

function folders(tree: ProjectReview['tree'], query: string) {
  const root = new Map<string, Entry>()
  for (const entry of tree) {
    if (!entry.path.toLowerCase().includes(query)) continue
    const parts = entry.path.split(/[\\/]/)
    let current = root
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i]
      const node: Entry = current.get(name) ?? { path: parts.slice(0, i + 1).join('/') }
      current.set(name, node)
      if (i < parts.length - 1 || entry.kind === 'directory') {
        node.children ??= new Map()
        current = node.children
      }
    }
  }
  return root
}

export function ProjectTree({ project, absolute }: { project: Pick<ProjectReview, 'tree' | 'path'>; absolute: boolean }) {
  const [filter, changeFilter] = useState('')
  const [selected, select] = useState('')
  const query = filter.trim().toLowerCase()
  const root = useMemo(() => folders(project.tree, query), [project.tree, query])
  function list(nodes: Map<string, Entry>) {
    const items = Array.from(nodes).sort(([a, x], [b, y]) =>
      Number(!!y.children) - Number(!!x.children) || a.localeCompare(b),
    )
    return (
      <ul>
        {items.map(([name, { path, children }]) => (
          <li key={path}>
            {children ? (
              <details open={!!query}>
                <summary onClick={() => select(path)}>{name}/</summary>
                {children.size ? list(children) : <span className="hr-muted">No entries listed</span>}
              </details>
            ) : (
              <button
                type="button"
                className={selected === path ? 'hr-file-selected' : ''}
                onClick={() => select(path)}
              >
                <Icon name="code" size={14} />{name}
              </button>
            )}
          </li>
        ))}
      </ul>
    )
  }
  return (
    <div className="hr-tree">
      <div className="hr-tree-tools">
        <input
          type="search"
          placeholder="Find a file or directory"
          aria-label="Filter project tree"
          value={filter}
          onKeyDown={(e) => {
            // In a task dialog, filtering the file tree must never send a task.
            if (e.key === 'Enter') e.preventDefault()
          }}
          onChange={(e) => {
            changeFilter(e.target.value)
            select('')
          }}
        />
        <span className="hr-muted">{project.tree.length} entries listed</span>
      </div>
      {selected && <ReviewPath absolute={absolute} key={selected} root={project.path} path={selected} />}
      {root.size ? (
        <div className="hr-directory" key={query}>{list(root)}</div>
      ) : (
        <p className="hr-muted">{query ? 'No matching paths.' : 'No entries to display.'}</p>
      )}
    </div>
  )
}
