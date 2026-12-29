import type { Project } from '#shared/projects'
import { listVisibleProjects } from '../utils/catalog'

/**
 * GET /api/projects: the folders the actor may see, subfolders included with
 * their `parent`. Owners and editors see every folder, and another account those
 * that hold a deck it can list. `canCreateDeck` says whether the actor may
 * create a deck in each one. The answer depends on the session: a call from the
 * server forwards the cookie (`useRequestFetch`).
 */
export default defineEventHandler(async (event): Promise<Project[]> => {
  return await listVisibleProjects(event)
})
