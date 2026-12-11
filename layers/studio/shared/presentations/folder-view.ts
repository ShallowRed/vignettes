import type { Project } from '../projects/schema'
import type { PresentationListItem } from './list-item'
import { parentOf, rootFolderOf } from '@vignettes/core/deck'
import { isInSubtree, lastFolderSegment } from '../projects/folders.ts'
import { UNGROUPED_PROJECT } from './catalog-view.ts'

// Pure, framework-free view-model for the catalog's folder grid (the primary
// entry point). Folders are a grouping *view* over the already access-filtered
// catalog, enriched with project metadata (title/color) — never a second,
// unfiltered listing of projects. The server decides which projects are visible
// (see server/utils/catalog.ts); this only shapes what those inputs render to.

/** Reserved route slug for the no-project ("Divers") bucket. */
export const UNGROUPED_FOLDER_SLUG = 'divers'

export interface CatalogFolder {
  /** Route path: `/projects/<routeSlug>`, the folder path of a named or orphan folder. */
  routeSlug: string
  /** Empty for the ungrouped folder, which the interface names. */
  title: string
  /** Number of visible decks in the folder and its subfolders. */
  count: number
  color: string | null
  /** Bare lucide name; null = the default folder icon. */
  icon: string | null
  /** True for the reserved no-project bucket. */
  ungrouped: boolean
}

/** The visible decks filed in `folder` or, for a top-level folder, in one of its subfolders. */
export function subtreeDeckCount(items: PresentationListItem[], folder: string): number {
  return items.filter(d => d.project && d.project !== UNGROUPED_PROJECT && isInSubtree(d.project, folder)).length
}

/**
 * The cards of the folders whose parent is `parent` (null for the top level):
 * named folders in the order of `named`, then orphan folders (decks pointing at
 * a path with no row, or at a subfolder of one), sorted by path. A card counts
 * the decks of its subtree.
 */
function folderCards(
  parent: string | null,
  named: Project[],
  items: PresentationListItem[],
  projects: Project[],
): CatalogFolder[] {
  const known = new Set(projects.map(p => p.slug))
  const level = (path: string) => parent === null ? rootFolderOf(path) : (parentOf(path) === parent ? path : null)
  const orphans = [...new Set(items.map(d => d.project)
    .filter((k): k is string => !!k && k !== UNGROUPED_PROJECT && !known.has(k))
    .map(level)
    .filter((path): path is string => path !== null && !known.has(path)))]
    .sort((a, b) => a.localeCompare(b))
  const meta = new Map(projects.map(p => [p.slug, p]))

  return [...named.map(p => p.slug), ...orphans].map(path => ({
    routeSlug: path,
    title: meta.get(path)?.title ?? lastFolderSegment(path),
    count: subtreeDeckCount(items, path),
    color: meta.get(path)?.color ?? null,
    icon: meta.get(path)?.icon ?? null,
    ungrouped: false,
  }))
}

/**
 * Build the folder grid of the home page from the visible decks and the visible
 * projects: the top-level folders, each counting the decks of its subtree.
 *
 * Order: named projects first, in the order they arrive (the API sorts them by
 * `order` then title); orphan folders next (decks pointing at a legacy free-text
 * project with no row), sorted by slug; the ungrouped "Divers" bucket last, only
 * when it holds decks. Empty named folders are kept — the server only returns an
 * empty project to actors allowed to see it (privileged), so a freshly created
 * project is visible before it has any deck.
 */
export function buildCatalogFolders(
  items: PresentationListItem[],
  projects: Project[] = [],
): CatalogFolder[] {
  const folders = folderCards(null, projects.filter(p => parentOf(p.slug) === null), items, projects)

  const ungrouped = items.filter(d => (d.project ?? UNGROUPED_PROJECT) === UNGROUPED_PROJECT)
  if (ungrouped.length) {
    folders.push({
      routeSlug: UNGROUPED_FOLDER_SLUG,
      title: '',
      count: ungrouped.length,
      color: null,
      icon: null,
      ungrouped: true,
    })
  }
  return folders
}

/**
 * The subfolders of a top-level folder, as cards: the named ones in the order
 * they arrive (the API sorts them by `order` then title), then the orphan ones.
 * A subfolder has no subfolder.
 */
export function buildSubfolders(
  folder: string,
  items: PresentationListItem[],
  projects: Project[] = [],
): CatalogFolder[] {
  if (parentOf(folder) !== null)
    return []
  const named = projects.filter(p => parentOf(p.slug) === folder)
  return folderCards(folder, named, items, projects)
}

/** One card of a folder: a deck, or the versions of one presentation. */
export interface FolderEntry {
  /** Set when the card gathers the versions of a family. */
  family?: string
  /** The versions, most recently changed first; a single deck otherwise. */
  variants: PresentationListItem[]
}

export interface FolderContents {
  entries: FolderEntry[]
  /** Decks another deck replaces, most recently changed first. */
  superseded: PresentationListItem[]
}

const byRecentChange = (a: PresentationListItem, b: PresentationListItem) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)

/**
 * Shape a folder's decks into cards. A replaced deck leaves the grid for the
 * former versions. The other decks of a family share one card, and the cards
 * are ordered by their most recent change.
 */
export function buildFolderContents(decks: PresentationListItem[]): FolderContents {
  const superseded = decks.filter(d => d.supersededBy).sort(byRecentChange)
  const families = new Map<string, PresentationListItem[]>()
  const entries: FolderEntry[] = []
  for (const deck of decks.filter(d => !d.supersededBy)) {
    if (!deck.family) {
      entries.push({ variants: [deck] })
      continue
    }
    if (!families.has(deck.family)) {
      families.set(deck.family, [])
      entries.push({ family: deck.family, variants: families.get(deck.family)! })
    }
    families.get(deck.family)!.push(deck)
  }
  for (const entry of entries)
    entry.variants.sort(byRecentChange)
  entries.sort((a, b) => byRecentChange(a.variants[0]!, b.variants[0]!))
  return { entries, superseded }
}
