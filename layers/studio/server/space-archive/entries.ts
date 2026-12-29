import type { ArchiveEntry } from '@vignettes/core/deck'
import type { Base } from '@vignettes/core/digest'
import type { SpaceStores } from '../db/ports.ts'
import { deckFile } from '@vignettes/archive'
import { PULLED_MEDIA_FOLDER, pulledImageNames, withPulledImages } from '@vignettes/core/deck'
import { textBase } from '@vignettes/core/digest'
import { mediaNamesIn } from '@vignettes/core/media'
import { referencedImages } from '../../shared/storage/media-refs.ts'

// The files of a space, for the download of the studio and for the command
// `space-export`, which Node runs outside Nitro: imports by relative path.

/** The names an archive gives to its folders and to the list of the images it goes without, in the language of the studio. */
export const ARCHIVE_NAMES = {
  fr: { trash: 'corbeille', drafts: 'brouillons', missing: 'images-manquantes.txt' },
  en: { trash: 'trash', drafts: 'drafts', missing: 'missing-images.txt' },
}
export type ArchiveNames = typeof ARCHIVE_NAMES.fr

/** Where the files of a space come from. */
export interface SpaceSource {
  space: number
  /** The origin of the studio, which each archive of a deck names. */
  instance: string
  stores: Pick<SpaceStores, 'archive' | 'catalog'>
  readImage: (name: string) => Promise<Uint8Array | undefined>
  /** The text of the draft of a deck, null when it has none. */
  readDraft: (slug: string) => Promise<string | null>
  /** Throws once the space may not be read, before each deck and at the end. */
  assertReadable: () => Promise<void>
}

const encoder = new TextEncoder()

/**
 * The entries of a text of a deck, as its own download gives it. A text whose
 * images pass the bounds of an archive comes with them in a folder, whose name
 * holds a dot, unlike a slug.
 */
async function* downloadEntries(source: SpaceSource, folder: string, slug: string, raw: string, base: () => Promise<Base>, missing: string[]): AsyncGenerator<ArchiveEntry> {
  const file = await deckFile({ slug, raw, read: source.readImage, origin: async () => ({ instance: source.instance, space: source.space, slug, ...await base() }) })
  if (file.kind === 'archive') {
    missing.push(...file.missing.map(name => `${folder}${slug}.zip : ${name}`))
    yield { path: `${folder}${slug}.zip`, data: file.data }
    return
  }
  if (file.reason !== 'too-large') {
    missing.push(...pulledImageNames(raw).map(name => `${folder}${slug}.md : ${name}`))
    yield { path: `${folder}${slug}.md`, data: encoder.encode(raw) }
    return
  }
  const deck = `${folder}${slug}.deck/`
  const kept = new Set<string>()
  for (const name of pulledImageNames(raw)) {
    const data = await source.readImage(name)
    if (data) {
      kept.add(name)
      yield { path: `${deck}${PULLED_MEDIA_FOLDER}/${name}`, data }
    }
    else {
      missing.push(`${deck}${slug}.md : ${name}`)
    }
  }
  yield { path: `${deck}${slug}.md`, data: encoder.encode(withPulledImages(raw, kept)) }
}

/**
 * The images a text names in another way than a download carries, such as
 * `/media/<name>?v=2` or in a style: they come in a folder beside its file,
 * since nothing else keeps them once the space is erased.
 */
async function* otherImageEntries(source: SpaceSource, folder: string, slug: string, raw: string, missing: string[]): AsyncGenerator<ArchiveEntry> {
  const carried = new Set(pulledImageNames(raw))
  // An image of another site may have such a name.
  const uploaded = new Set(referencedImages(raw))
  for (const name of mediaNamesIn(raw)) {
    if (carried.has(name))
      continue
    const data = await source.readImage(name)
    if (data)
      yield { path: `${folder}${slug}.images/${name}`, data }
    else if (uploaded.has(name))
      missing.push(`${folder}${slug} : ${name}`)
  }
}

async function* textEntries(source: SpaceSource, folder: string, slug: string, raw: string, base: () => Promise<Base>, missing: string[]): AsyncGenerator<ArchiveEntry> {
  yield* downloadEntries(source, folder, slug, raw, base, missing)
  yield* otherImageEntries(source, folder, slug, raw, missing)
}

/**
 * The files of a space, read one deck at a time: its published text, and its
 * draft when it differs. `missing` receives the images that are gone, which the
 * last file lists.
 */
export async function* spaceEntries(source: SpaceSource, names: ArchiveNames, missing: string[] = []): AsyncGenerator<ArchiveEntry> {
  const { archive, catalog } = source.stores
  for (const { slug, trashed, publishedVersionId } of await archive.list()) {
    await source.assertReadable()
    const folder = trashed ? `${names.trash}/` : ''
    const published = publishedVersionId === null ? null : (await catalog.versionTexts([publishedVersionId]))[0]?.raw ?? null
    const draft = await source.readDraft(slug)
    if (published !== null)
      yield* textEntries(source, folder, slug, published, () => textBase({ published }), missing)
    if (draft !== null && draft !== published)
      yield* textEntries(source, `${folder}${names.drafts}/`, slug, draft, () => textBase({ published, draft }), missing)
  }
  await source.assertReadable()
  if (missing.length)
    yield { path: names.missing, data: encoder.encode(`${missing.join('\n')}\n`) }
}
