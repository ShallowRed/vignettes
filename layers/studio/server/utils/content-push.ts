import type { DirectoryEntryNames } from '#shared/presentations'
import type { ArchivedDeckAxes, ArchiveWrite, ContentArchive } from '../db/ports'
import type { PublicationProblem } from './reading-queue'
import { isAccessPasswordHash } from '#shared/access/password-shape'
import { aliasClash, bundleNameClash, isFrozen, keptPrivate, PRIVATE_ACCESS, publicationAccess, slugClash } from '#shared/presentations'
import { inFolder, prepareDeckWrite, splitFrontmatter } from '@vignettes/core/deck'
import { PublishedVersionChangedError } from '../db/ports'
import { lifecycleConflict } from './deck-lifecycle'
import { PublicationRefusedError } from './publication'

/** A stub of the content directory, sent by `content:push`. */
export interface PushedStub {
  slug: string
  raw: string
  /** The alias the `registry.yml` entry gives the deck. */
  registry: { alias: string } | null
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
  /** The folder the frontmatter names when the instance has none of that slug outside the trash. */
  folderMissing: string | null
  /** The text written asks for a status that the space does not allow: the deck is private. */
  keptPrivate?: true
  draft?: DraftFollow
}

/**
 * Pushes stubs into the archive, or with `apply` false says what it would do.
 * A deck the instance does not know is created managed, its access axes read
 * from the frontmatter (status defaults to private, fail closed). A deck it
 * knows gets a new published version, and its title and theme follow the file,
 * access axes untouched, as a publish from the editor does. In a space that does
 * not publish (`publishes`), both are left private. A created deck is
 * live. A registry entry sets the alias. `name-taken` refuses an alias that is
 * the slug, the alias or the bundle name of another deck, a bundle name already
 * taken in the directory, and a created slug that is the alias of another deck.
 * A trashed deck, and a frozen or archived one, which the unfreeze makes
 * editable, are left out; an identical text changes nothing. A `folder` files
 * a created deck there, and the `project` key of the text takes that folder
 * (`inFolder`); a known deck filed elsewhere is refused, since the studio
 * moves a deck with its family. The caller checks that the folder exists.
 *
 * `check` gives the errors of a text that block its publication, which refuse
 * the whole push before any write. It takes a while: the push is planned again
 * after it, and a deck published meanwhile refuses every write
 * (`PublishedVersionChangedError`).
 */
export async function pushStubs(archive: ContentArchive, stubs: PushedStub[], { apply, folder, publishes, check }: { apply: boolean, folder?: string, publishes: boolean, check: (raw: string) => Promise<PublicationProblem[]> }): Promise<{ results: PushResult[], republished: Republished[] }> {
  const plan = await planPush(archive, stubs, folder, publishes)
  const refused: Record<string, PublicationProblem[]> = {}
  for (const { slug, raw } of plan.versions) {
    const problems = await check(raw)
    if (problems.length)
      refused[slug] = problems
  }
  if (Object.keys(refused).length)
    throw new PublicationRefusedError(refused)
  if (!apply || !plan.versions.length)
    return plan

  const { results, republished, writes, versions } = await planPush(archive, stubs, folder, publishes)
  const read = new Map(plan.versions.map(version => [version.slug, version.replaces]))
  for (const { slug, replaces } of versions) {
    if (read.get(slug) !== replaces)
      throw new PublishedVersionChangedError(slug)
  }
  await archive.apply(writes, { by: 'content-push', at: new Date() })
  return { results, republished }
}

interface PushPlan {
  results: PushResult[]
  republished: Republished[]
  writes: ArchiveWrite[]
  /** The versions among the writes. */
  versions: { slug: string, raw: string, replaces: number | null }[]
}

/** What a push does to the decks as the archive holds them now. */
async function planPush(archive: ContentArchive, stubs: PushedStub[], folder: string | undefined, publishes: boolean): Promise<PushPlan> {
  const decks = new Map((await archive.decks()).map(deck => [deck.slug, deck]))
  // The names of the directory, trashed decks included, and the aliases this batch gives.
  const directory = new Map<string, DirectoryEntryNames>([...decks.values()].flatMap(deck =>
    deck.alias ? [[deck.slug, { slug: deck.slug, alias: deck.alias, frozenBundle: deck.frozenBundle ?? undefined }] as const] : []))
  // The slugs of the archive, trashed decks included, and those this batch creates.
  const slugs = new Set(decks.keys())
  const projects = new Set((await archive.projects()).filter(project => !project.trashed).map(project => project.slug))
  const results: PushResult[] = []
  const republished: Republished[] = []
  const writes: ArchiveWrite[] = []
  const versions: PushPlan['versions'] = []

  for (const stub of stubs) {
    const { slug, registry } = stub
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
    const written = action === 'create' || action === 'republish'
    results.push({ slug, action, folderMissing: project && !projects.has(project) ? project : null, ...(written && keptPrivate(raw, publishes) && { keptPrivate: true }) })
    if (!written)
      continue
    if (action === 'create' && slugClash([...directory.values()], slug))
      throw lifecycleConflict('name-taken', slug)
    slugs.add(slug)
    // The checks of a publish from the editor, its length limit included: the
    // collab room refuses a longer text.
    prepareDeckWrite({ slug, raw })
    if (action === 'republish')
      republished.push({ slug, previous: row!.raw, raw })

    const axes: ArchivedDeckAxes = action === 'create'
      ? { title: title ?? slug, lifecycle: 'live', theme, ...publicationAccess(undefined, raw, { accessFromText: true, publishes }) }
      : { ...(title !== null && { title }), ...(theme !== null && { theme }), ...(!publishes && PRIVATE_ACCESS) }
    if (registry) {
      const frozenBundle = row?.frozenBundle ?? undefined
      const entries = [...directory.values()]
      if (aliasClash(entries, slugs, slug, registry.alias) || bundleNameClash(entries, slug, frozenBundle ?? slug))
        throw lifecycleConflict('name-taken', slug)
      directory.set(slug, { slug, alias: registry.alias, frozenBundle })
      axes.alias = registry.alias
    }
    const version = { slug, raw, replaces: row?.publishedVersionId ?? null }
    versions.push(version)
    writes.push({ kind: 'deck', slug, axes }, { kind: 'version', ...version })
  }

  return { results, republished, writes, versions }
}
