import type { Project } from './schema'
import { folderSegments, parentOf } from '@vignettes/core/deck'

/** A folder holds subfolders, which hold decks: a folder path has one or two segments. */
export const MAX_FOLDER_DEPTH = 2

/** A folder path the studio accepts: `folder` or `folder/subfolder`, each segment a slug. */
export function isFolderPath(value: string): boolean {
  const segments = folderSegments(value)
  return segments !== null && segments.length <= MAX_FOLDER_DEPTH
}

/** `path` is `folder` itself or, when `folder` is a top-level folder, one of its subfolders. */
export function isInSubtree(path: string, folder: string): boolean {
  return path === folder || (parentOf(folder) === null && parentOf(path) === folder)
}

/** A folder as the studio reads it from its row: its parent comes from its path, and is never stored. */
export function folderFromRow(row: { slug: string, title: string, order: number, color: string | null, icon: string | null }): Project {
  const parent = parentOf(row.slug)
  return { slug: row.slug, ...(parent && { parent }), title: row.title, order: row.order, color: row.color ?? undefined, icon: row.icon ?? undefined }
}
