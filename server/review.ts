import { randomUUID } from 'node:crypto'
import type { ProjectReview } from '../src/types/review.ts'
import { inspectProject } from './projectTests.ts'
import { projectFiles } from './reviewFiles.ts'
import { repository } from './reviewGit.ts'

export async function projectOverview(path: unknown, privateDir: string): Promise<ProjectReview> {
  const root = inspectProject(path, privateDir).path
  const [files, git] = await Promise.all([projectFiles(root), repository(root)])
  if (git.note) files.notes.push(git.note)
  if (git.truncated) files.notes.push('Some Git entries were private or exceeded the preview limit.')
  const id = randomUUID()
  return {
    ...files,
    token: id,
    repository: git.repository,
    truncated: files.truncated || git.truncated,
  }
}
