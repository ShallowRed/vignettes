import type { DirectoryEntryNames } from '#shared/presentations'
import type { ArchivedDeckAxes, ArchiveWrite, ContentArchive } from '../db/ports'
import type { PublicationProblem } from './publication'
import { isAccessPasswordHash } from '#shared/access/password-shape'
import { aliasClash, bundleNameClash, isFrozen, slugClash } from '#shared/presentations'
import { inFolder, prepareDeckWrite, resolveDeckStatus, splitFrontmatter } from '@vignettes/core/deck'
import { lifecycleConflict } from './deck-lifecycle'
import { publicationRefusal, PublicationRefusedError } from './publication'

/** A stub of the content space, sent by `content:push`. */
export interface PushedStub {
  slug: string
  raw: string
  /** The alias the `registry.yml` entry gives the deck. */
  registry: { alias: string } | null
  /** Create the deck outside the catalog, whatever its frontmatter says. */
  unlisted: boolean
}

export type PushAction = 'create' | 'republish' | 'identical' | 'trashed' | 'frozen'

/**
 * What a republish did to the draft of the deck: it follows the new version
 * (`updated`), it keeps changes the editor did not publish (`kept`), the deck
 * has no draft (`none`), or the follow failed (`failed`).
 */
export type DraftFollow = 'updated' | 'kept' | 'none' | 'failed'

/** A deck the push gives a new published version: the version it replaces (null for a deck never published) and the text written. */
export interface Republished {
  slug: string
  previous: string | null
  raw: string
}

export interface PushResult {
  slug: string
  action: PushAction
  /** The folder the frontmatter names when the instance has none of that slug. */
  folderMissing: string | null
  draft?: DraftFollow
}

/**
 * Pushes stubs into the archive, or with `apply` false says what it would do.
 * A deck the instance does not know is created managed, its access axes read
 * from the frontmatter (status defaults to private, fail closed). A deck it
 * knows gets a new published version, and its title and theme follow the file,
 * access axes untouched, as a publish from the editor does. A created deck is
 * live. A registry entry sets the alias. `name-taken` refuses an alias that is
 * the slug, the alias or the bundle name of another deck, a bundle name already
 * taken in the directory, and a created slug that is the alias of another deck.
 * A trashed deck, and a frozen or archived one, which the unfreeze makes
 * editable, are left out; an identical text changes nothing. A `folder` files
 * a created deck there, and the `project` key of the text takes that folder
 * (`inFolder`); a known deck filed elsewhere is refused, since the studio
 * moves a deck with its family. The caller checks that the folder exists.
 */
export async function pushStubs(archive: ContentArchive, stubs: PushedStub[], { apply, folder }: { apply: boolean, folder?: string }): Promise<{ results: PushResult[], republished: Republished[] }> {
  const decks = new Map((await archive.decks()).map(deck => [deck.slug, deck]))
  // The names of the directory, trashed decks included, and the aliases this batch gives.
  const directory = new Map<string, DirectoryEntryNames>([...decks.values()].flatMap(deck =>
    deck.alias ? [[deck.slug, { slug: deck.slug, alias: deck.alias, frozenBundle: deck.frozenBundle ?? undefined }] as const] : []))
  // The slugs of the archive, trashed decks included, and those this batch creates.
  const slugs = new Set(decks.keys())
  const projects = new Set((await archive.projects()).map(project => project.slug))
  const results: PushResult[] = []
  const republished: Republished[] = []
  const writes: ArchiveWrite[] = []
  // The decks whose text holds an error refuse the whole push, before any write.
  const refused: Record<string, PublicationProblem[]> = {}

  for (const stub of stubs) {
    const { slug, registry, unlisted } = stub
    // A text that already names the folder stays as written, so pushing it again is a no-op.
    const raw = folder && splitFrontmatter(stub.raw).data.project !== folder ? inFolder(stub.raw, folder) : stub.raw
    const meta = splitFrontmatter(raw).data as Record<string, unknown>
    const accessPassword = (meta.accessPassword as string | undefined) ?? null
    // The column holds the scrypt output of `hashAccessPassword`, so a plaintext
    // password here would lock the deck for everyone.
    if (accessPassword !== null && !isAccessPasswordHash(accessPassword))
      throw new Error(`${slug}: accessPassword is not a hash produced by the application`)
    const title = (meta.title as string | undefined) ?? null
    const theme = (meta.theme as string | undefined) ?? null
    const project = (meta.project as string | undefined) ?? null

    const row = decks.get(slug)
    if (folder && row && !row.trashed && row.project !== folder)
      throw new Error(`${slug}: filed in ${row.project ? `"${row.project}"` : 'no folder'}, move it to "${folder}" from the studio`)
    const action: PushAction = !row ? 'create' : row.trashed ? 'trashed' : isFrozen(row) ? 'frozen' : row.raw === raw ? 'identical' : 'republish'
    results.push({ slug, action, folderMissing: project && !projects.has(project) ? project : null })
    if (action !== 'create' && action !== 'republish')
      continue
    if (action === 'create' && slugClash([...directory.values()], slug))
      throw lifecycleConflict('name-taken', slug)
    slugs.add(slug)
    // The checks of a publish from the editor, its length limit included: the
    // collab room refuses a longer text.
    prepareDeckWrite({ slug, raw })
    const problems = publicationRefusal(raw)
    if (problems.length)
      refused[slug] = problems
    if (action === 'republish')
      republished.push({ slug, previous: row!.raw, raw })

    const axes: ArchivedDeckAxes = action === 'create'
      ? { title: title ?? slug, status: resolveDeckStatus(raw), lifecycle: 'live', project, theme, accessPasswordHash: accessPassword, unlisted: Boolean(meta.unlisted) || unlisted }
      : { ...(title !== null && { title }), ...(theme !== null && { theme }) }
    if (registry) {
      const frozenBundle = row?.frozenBundle ?? undefined
      const entries = [...directory.values()]
      if (aliasClash(entries, slugs, slug, registry.alias) || bundleNameClash(entries, slug, frozenBundle ?? slug))
        throw lifecycleConflict('name-taken', slug)
      directory.set(slug, { slug, alias: registry.alias, frozenBundle })
      axes.alias = registry.alias
    }
    writes.push({ kind: 'deck', slug, axes }, { kind: 'version', slug, raw })
  }

  if (Object.keys(refused).length)
    throw new PublicationRefusedError(refused)
  if (apply && writes.length)
    await archive.apply(writes, { by: 'content-push', at: new Date() })
  return { results, republished }
}
