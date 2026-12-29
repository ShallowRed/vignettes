import type { Project } from '#shared/projects'
import { listVisibleProjects } from '../utils/catalog'

/**
 * GET /api/projects: the folders the actor may see: all of them for owners and
 * editors, and for another account those that hold a deck it may list. The
 * answer depends on the session: forward the cookie on the server
 * (`useRequestFetch`).
 */
export default defineEventHandler(async (event): Promise<Project[]> => {
  return await listVisibleProjects(event)
})
