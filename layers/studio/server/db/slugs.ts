import { joinFolderPath } from '@vignettes/core/deck'
import { UNGROUPED_FOLDER_SLUG } from '../../shared/presentations/folder-view.ts'
import { slugifyProject } from '../../shared/projects/schema.ts'

/** A folder path no project takes: `/projects/<UNGROUPED_FOLDER_SLUG>` lists the decks without a project. A subfolder may take that segment. */
export function isReservedProjectSlug(path: string): boolean {
  return path === UNGROUPED_FOLDER_SLUG
}

/** The name itself, then `-2`, `-3`… while it is taken. */
export function freeName(base: string, isTaken: (name: string) => boolean): string {
  let name = base
  let n = 2
  while (isTaken(name))
    name = `${base}-${n++}`
  return name
}

/** First free segment under `parent` from the title, while `taken` holds the path or it is reserved. */
export function freeProjectSlug(title: string, parent: string | null | undefined, taken: ReadonlySet<string>): string {
  return freeName(slugifyProject(title) || 'projet', (slug) => {
    const path = joinFolderPath(parent, slug)
    return taken.has(path) || isReservedProjectSlug(path)
  })
}
