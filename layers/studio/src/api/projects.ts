import type { CreateProjectInput, Project, ProjectPatch } from '#shared/projects'
import type { Fetcher } from './http'

/** Project writes. `trash` soft-deletes the folder and its subtree together; a folder path is one URL segment. */
export const projectApi = {
  create: (fetch: Fetcher, body: CreateProjectInput) =>
    fetch<Project>('/api/admin/projects', { method: 'POST', body }),
  update: (fetch: Fetcher, slug: string, body: ProjectPatch) =>
    fetch<Project>(`/api/admin/projects/${encodeURIComponent(slug)}`, { method: 'PATCH', body }),
  trash: (fetch: Fetcher, slug: string) =>
    fetch(`/api/admin/projects/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
}
