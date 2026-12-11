import { joinFolderPath } from '@vignettes/core/deck'
import { UNGROUPED_FOLDER_SLUG } from '../../shared/presentations/folder-view.ts'
import { slugifyProject } from '../../shared/projects/schema.ts'

/** A folder path no project takes: `/projects/<UNGROUPED_FOLDER_SLUG>` lists the decks without a project. A subfolder may take that segment. */
export function isReservedProjectSlug(path: string): boolean {
  return path === UNGROUPED_FOLDER_SLUG
}

/** First free segment under `parent` from the title: the slug, then `-2`, `-3`… while `taken` holds the path or it is reserved. */
export function freeProjectSlug(title: string, parent: string | null | undefined, taken: ReadonlySet<string>): string {
  const base = slugifyProject(title) || 'projet'
  let slug = base
  let n = 2
  while (taken.has(joinFolderPath(parent, slug)) || isReservedProjectSlug(joinFolderPath(parent, slug)))
    slug = `${base}-${n++}`
  return slug
}
