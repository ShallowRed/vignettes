import type { DeckGrant } from '#shared/access'
import type { ProjectDirectory } from '#shared/projects'
import type { ContentSource, DeckDirectory, DeckDirectoryEntry } from '@vignettes/core/deck'
import type { ContentArchive, DeckGrantStore, DeckMetaStore, MediaIndex } from '../db/ports'
import { servedAccess, strongerGrant } from '#shared/access'
import { deckPage } from '#shared/origins'
import { grantFolderOf } from '#shared/projects'
import { isDeckSlug, parentOf } from '@vignettes/core/deck'
import { useStores } from './db'
import { spacePublishes } from './space'
import { withinSpaceLimits } from './space-limits'

/**
 * The database is the runtime source of truth for all deck content and metadata;
 * `presentations/` git is the exported archive, never read at request time.
 */

/** The database-backed content ports (published versions). */
export function useDbContent() {
  const { writer, ...content } = useStores().content
  return { ...content, writer: { ...writer, save: (deck: Parameters<typeof writer.save>[0]) => withinSpaceLimits(writer.save(deck)) } }
}

/** Published deck markdown: the database version. */
export const publishedSource: ContentSource = {
  id: 'db',
  load(slug) {
    return useDbContent().source.load(slug)
  },
}

/** The published versions of a deck, for the history panel. */
export function useVersionHistory() {
  return useStores().versionHistory
}

/**
 * Deck catalog/access metadata rows (truth for managed decks), each with the
 * access its space serves (`servedAccess`): the one way the server reads them.
 */
export function useDeckMeta(): DeckMetaStore {
  const rows = useStores().deckMeta
  return {
    ...rows,
    async get(slug) {
      const row = await rows.get(slug)
      return row && servedAccess(row, await spacePublishes())
    },
    async listManaged() {
      const publishes = await spacePublishes()
      return (await rows.listManaged()).map(row => servedAccess(row, publishes))
    },
    async listTrashed() {
      const publishes = await spacePublishes()
      return (await rows.listTrashed()).map(row => servedAccess(row, publishes))
    },
    async update(slug, patch) {
      return servedAccess(await withinSpaceLimits(rows.update(slug, patch)), await spacePublishes())
    },
  }
}

/** Which decks reference each uploaded image (the visibility of `/media/**`). */
export function useMediaIndex(): MediaIndex {
  const index = useStores().mediaIndex
  return { ...index, reserve: (name, bytes) => withinSpaceLimits(index.reserve(name, bytes)) }
}

/** Per-deck permission grants. */
export function usePermissionStore(): DeckGrantStore {
  const grants = useStores().deckGrants
  return { ...grants, set: (...grant) => withinSpaceLimits(grants.set(...grant)) }
}

/** Project-scoped permission grants (master key over a project's decks). */
export function useProjectPermissionStore() {
  const grants = useStores().projectGrants
  return { ...grants, set: (...grant: Parameters<typeof grants.set>) => withinSpaceLimits(grants.set(...grant)) }
}

/** Project lifecycle writes (create / rename / trash / restore / purge). */
export function useProjectStore() {
  const folders = useStores().projects
  return { ...folders, create: (folder: Parameters<typeof folders.create>[0]) => withinSpaceLimits(folders.create(folder)) }
}

/** The rows the content scripts exchange with an instance. */
export function useContentArchive(): ContentArchive {
  const archive = useStores().archive
  return { ...archive, apply: (...writes) => withinSpaceLimits(archive.apply(...writes)), add: (...arrival) => withinSpaceLimits(archive.add(...arrival)) }
}

/** Rewrites of the stored content, such as a theme rename. */
export function useContentRewrites() {
  return useStores().rewrites
}

/**
 * Reads the liveness of a subfolder from its row, by default, and applies
 * `grantFolderOf` to it. A top-level folder is answered without a query.
 */
export async function folderGrantScope(
  project: string | null | undefined,
  isLive: (path: string) => Promise<boolean> | boolean = async path => (await useStores().projectDirectory.resolve(path)) !== null,
): Promise<string | null> {
  const live = !!project && parentOf(project) !== null && await isLive(project)
  return grantFolderOf(project, () => live)
}

/**
 * Effective grants: per-deck grants folded with the grants a user holds on the
 * folder of each deck (`folderGrantScope`; the stronger scope wins). This is what
 * access decisions and the catalog consume, so a folder grant opens every deck of
 * the folder and of its live subfolders.
 */
export function useGrants() {
  const stores = useStores()

  return {
    async get(deckSlug: string, userId: number): Promise<DeckGrant | undefined> {
      const folder = await folderGrantScope(await stores.deckMeta.projectOf(deckSlug))
      const [deckGrant, projectGrant] = await Promise.all([
        stores.deckGrants.get(deckSlug, userId),
        folder ? stores.projectGrants.get(folder, userId) : Promise.resolve(null),
      ])
      return strongerGrant(deckGrant ?? undefined, projectGrant ?? undefined)
    },

    async listForUser(userId: number): Promise<Map<string, DeckGrant>> {
      const [deckGrants, projectGrants] = await Promise.all([
        stores.deckGrants.listForUser(userId),
        stores.projectGrants.listForUser(userId),
      ])
      const effective = new Map(deckGrants)
      if (projectGrants.size > 0) {
        // Read once, at the first deck of a subfolder.
        let live: Promise<Set<string>> | undefined
        const isLive = async (path: string) => (await (live ??= stores.projectDirectory.list().then(list => new Set(list.map(p => p.slug))))).has(path)
        for (const [slug, project] of await stores.deckMeta.projectsBySlug()) {
          const folder = await folderGrantScope(project, isLive)
          const pg = folder ? projectGrants.get(folder) : undefined
          if (pg)
            effective.set(slug, strongerGrant(effective.get(slug), pg)!)
        }
      }
      return effective
    },
  }
}

// Directories resolve the stores lazily (per call), so the connection is only
// opened after the migration plugin has run — never at module import.

/** Alias directory: database rows (aliases, lifecycle, frozen-bundle mapping). */
export const deckDirectory: DeckDirectory = {
  resolveAlias: alias => useStores().deckDirectory.resolveAlias(alias),
  list: () => useStores().deckDirectory.list(),
}

/**
 * The deck the `/frozen/<name>/` segment names: by the bundle it declares, which
 * is the name `/p/` redirects to, or else by its alias.
 */
export async function deckOfBundleName(name: string): Promise<DeckDirectoryEntry | null> {
  const all = await deckDirectory.list()
  return all.find(entry => (entry.frozenBundle ?? entry.slug) === name) ?? await deckDirectory.resolveAlias(name)
}

/**
 * The slug of the deck a page names: `/slides/<slug or alias>`, `/p/<alias>`,
 * `/unlock/<slug or alias>` or `/frozen/<bundle>/…`; `null` for any other path.
 */
export async function deckOfPagePath(path: string): Promise<string | null> {
  const match = deckPage(path)
  if (!match)
    return null
  const { page, rest } = match
  let name: string
  try {
    name = decodeURIComponent(page === 'frozen' ? rest.split('/')[0]! : rest.replace(/\/+$/, ''))
  }
  catch {
    return null
  }
  if (page === 'frozen')
    return isDeckSlug(name) ? (await deckOfBundleName(name))?.slug ?? null : null
  const entry = await deckDirectory.resolveAlias(name)
  if (entry)
    return entry.slug
  return page !== 'p' && isDeckSlug(name) ? name : null
}

/** Project directory: database rows. */
export const projectDirectory: ProjectDirectory = {
  list: () => useStores().projectDirectory.list(),
  resolve: slug => useStores().projectDirectory.resolve(slug),
}
