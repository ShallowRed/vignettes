import type { TrashListing } from '#shared/trash'
/**
 * GET /api/admin/trash: the corbeille: trashed folders whose parent is live,
 * each with the trashed subfolders and the deck count of its subtree, and the
 * trashed decks whose folder is live. A subfolder or a deck of a trashed folder's
 * subtree is listed under that folder, which restores and purges it. Privileged
 * only.
 */
import { assertPrivileged } from '../../../utils/access'

import { useDeckMeta, useProjectStore } from '../../../utils/sources'

export default defineEventHandler(async (event): Promise<TrashListing> => {
  await assertPrivileged(event)

  const [projects, allDecks] = await Promise.all([
    useProjectStore().listTrashed(),
    useDeckMeta().listTrashed(),
  ])
  const trashedProjects = new Set(projects.map(p => p.slug))
  const decks = allDecks
    .filter(d => !(d.project && trashedProjects.has(d.project)))
    .map(d => ({ slug: d.slug, title: d.title, project: d.project, status: d.status }))

  // `Project.title` is optional at the type level; the store always sets it.
  const summary = (p: typeof projects[number]) => ({ slug: p.slug, title: p.title ?? p.slug, deckCount: p.deckCount })
  return {
    projects: projects
      .filter(p => !(p.parent && trashedProjects.has(p.parent)))
      .map((p) => {
        const subfolders = projects.filter(child => child.parent === p.slug).map(summary)
        return {
          ...summary(p),
          color: p.color ?? null,
          deckCount: subfolders.reduce((sum, child) => sum + child.deckCount, p.deckCount),
          ...(subfolders.length > 0 && { subfolders }),
        }
      }),
    decks,
  }
})
