import type { ProjectInfo, ProjectSpec } from '../types/atlas'
import type { ProjectReview } from '../types/review'

// Both routes remember the last inspected folder for this tab. Attaching it
// to a task and authorizing tests are always separate, explicit actions.
export const savedFolder = 'office.reviewFolder'

export type ProjectAttachment = ProjectInfo &
  Pick<ProjectReview, 'tree' | 'stack' | 'truncated' | 'workflow'> & { test: string }

type Request = <T>(params: Record<string, string>) => Promise<T>

export async function loadAttachment(request: Request, path?: string): Promise<ProjectAttachment | null> {
  const info = path === undefined
    ? await request<ProjectInfo | null>({ action: 'pick' })
    : await request<ProjectInfo>({ action: 'inspect', path })
  if (!info) return null
  const preview = await request<ProjectReview>({ action: 'overview', path: info.path })
  if (preview.path !== info.path) throw new Error('The folder changed. Select it again.')
  return {
    path: info.path,
    tests: info.tests,
    ...(preview.workflow && { workflow: preview.workflow }),
    tree: preview.tree,
    stack: preview.stack,
    truncated: preview.truncated,
    test: 'none',
  }
}

// Keep the tree, stack and available commands out of task submissions.
export function taskProject({ path, test }: ProjectAttachment): ProjectSpec {
  return { path, test }
}
