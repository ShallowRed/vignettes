import type { TrashListing } from '#shared/trash'
import { isInSubtree } from '#shared/projects'
import { assertPrivileged } from '../../../utils/access'

import { useDeckMeta, useProjectStore } from '../../../utils/sources'

/**
 * GET /api/admin/trash: the trashed folders and decks, for owners and editors.
 * A trashed folder gives its subfolders and the count of its decks, which are
 * restored and erased with it.
 */
export default defineEventHandler(async (event): Promise<TrashListing> => {
  await assertPrivileged(event)

  const [projects, allDecks] = await Promise.all([
    useProjectStore().listTrashed(),
    useDeckMeta().listTrashed(),
  ])
  const trashedProjects = new Set(projects.map(p => p.slug))
  // A deck belongs to a folder by its path, as the store reads the subtree.
  const deckCount = (folder: string) => allDecks.filter(d => d.project && isInSubtree(d.project, folder)).length
  const decks = allDecks
    .filter(d => !(d.project && projects.some(p => isInSubtree(d.project!, p.slug))))
    .map(d => ({ slug: d.slug, title: d.title, project: d.project, status: d.status }))

  // `Project.title` is optional at the type level; the store always sets it.
  const summary = (p: typeof projects[number]) => ({ slug: p.slug, title: p.title ?? p.slug, deckCount: deckCount(p.slug) })
  return {
    projects: projects
      .filter(p => !(p.parent && trashedProjects.has(p.parent)))
      .map((p) => {
        const subfolders = projects.filter(child => child.parent === p.slug).map(summary)
        return {
          ...summary(p),
          color: p.color ?? null,
          ...(subfolders.length > 0 && { subfolders }),
        }
      }),
    decks,
  }
})
