import type { Project } from './schema'
import { folderSegments, joinFolderPath, parentOf, rootFolderOf } from '@vignettes/core/deck'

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

/**
 * The folder whose grants open a deck filed in `project`: a top-level folder
 * itself; a live subfolder its top-level folder; any other path none, so a
 * subfolder that is trashed or unknown passes on no folder grant. `isLive` is
 * asked of a subfolder only.
 */
export function grantFolderOf(project: string | null | undefined, isLive: (subfolder: string) => boolean): string | null {
  if (!project)
    return null
  if (parentOf(project) === null)
    return project
  return isFolderPath(project) && isLive(project) ? rootFolderOf(project) : null
}

/** A folder as the studio reads it from its row: its parent comes from its path, and is never stored. */
export function folderFromRow(row: { slug: string, title: string, order: number, color: string | null, icon: string | null }): Project {
  const parent = parentOf(row.slug)
  return { slug: row.slug, ...(parent && { parent }), title: row.title, order: row.order, color: row.color ?? undefined, icon: row.icon ?? undefined }
}

/** The last segment of a folder path: the subfolder of `folder/subfolder`, or the path itself when it is not a folder path. */
export function lastFolderSegment(path: string): string {
  return folderSegments(path)?.at(-1) ?? path
}

/** The path a subfolder takes when its folder moves to `newParent`: the same last segment under the new path. */
export function renamedSubfolderPath(child: string, newParent: string): string {
  return joinFolderPath(newParent, lastFolderSegment(child))
}

/** The name of a folder for a reader: `Folder / Subfolder` for a subfolder, its title for a top-level folder. */
export function folderLabel(parentTitle: string | null, title: string): string {
  return parentTitle ? `${parentTitle} / ${title}` : title
}

/**
 * The folders of a folder picker, in the order of `projects`: each top-level
 * folder followed by its subfolders, labelled `Folder / Subfolder`. A subfolder
 * whose parent is absent comes last, labelled by its path.
 */
export function folderChoices(projects: Project[]): { value: string, label: string }[] {
  const titleOf = (p: Project) => p.title ?? p.slug
  const tops = projects.filter(p => !p.parent)
  const placed = new Set(tops.map(p => p.slug))
  const choices = tops.flatMap(top => [
    { value: top.slug, label: titleOf(top) },
    ...projects.filter(p => p.parent === top.slug).map(sub => ({ value: sub.slug, label: folderLabel(titleOf(top), titleOf(sub)) })),
  ])
  const strays = projects.filter(p => p.parent && !placed.has(p.parent)).map(p => ({ value: p.slug, label: p.slug }))
  return [...choices, ...strays]
}
