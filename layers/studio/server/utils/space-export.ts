import type { ArchiveEntry } from '@vignettes/core/deck'
import type { Base } from '@vignettes/core/digest'
import type { Writable } from 'node:stream'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { referencedImages } from '#shared/storage/media-refs'
import { deckFile, zipWriter } from '@vignettes/archive'
import { PULLED_MEDIA_FOLDER, pulledImageNames, withPulledImages } from '@vignettes/core/deck'
import { textBase } from '@vignettes/core/digest'
import { mediaNamesIn } from '@vignettes/core/media'
import { currentDraftText } from './collab'
import { serverConfig } from './config'
import { useInstanceStores, useStores } from './db'
import { readMedia } from './media-store'
import { currentSpace, withSpace } from './space'

/** The names an archive gives to its folders and to the list of the images it goes without, in the language of the studio. */
const NAMES = {
  fr: { trash: 'corbeille', drafts: 'brouillons', missing: 'images-manquantes.txt' },
  en: { trash: 'trash', drafts: 'drafts', missing: 'missing-images.txt' },
}
type Names = typeof NAMES.fr

/** How long the server waits for a browser that stopped reading. */
export const STALLED_AFTER_MS = 60_000
/** The bytes given to the browser at once, so that a slow one still asks for more within `STALLED_AFTER_MS`. */
const PIECE_BYTES = 64 * 1024

/** The archives that one instance sends at the same time: each holds its largest deck in memory. */
const MAX_ARCHIVES = 2
const sending = new Set<number>()

/** Takes the place of an archive for an account, one at a time: the call that gives it back, undefined when there is none. */
export function takeArchivePlace(account: number): (() => void) | undefined {
  if (sending.has(account) || sending.size >= MAX_ARCHIVES)
    return undefined
  sending.add(account)
  return () => sending.delete(account)
}

const encoder = new TextEncoder()
const readImage = async (name: string) => (await readMedia(name))?.body

/**
 * The entries of a text of a deck, as its own download gives it. A text whose
 * images pass the bounds of an archive comes with them in a folder, whose name
 * holds a dot, unlike a slug.
 */
async function* downloadEntries(folder: string, slug: string, raw: string, base: () => Promise<Base>, missing: string[]): AsyncGenerator<ArchiveEntry> {
  const file = await deckFile({ slug, raw, read: readImage, origin: async () => ({ instance: serverConfig().origins.studio!, space: currentSpace(), slug, ...await base() }) })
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
    const data = await readImage(name)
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
async function* otherImageEntries(folder: string, slug: string, raw: string, missing: string[]): AsyncGenerator<ArchiveEntry> {
  const carried = new Set(pulledImageNames(raw))
  // An image of another site may have such a name.
  const uploaded = new Set(referencedImages(raw))
  for (const name of mediaNamesIn(raw)) {
    if (carried.has(name))
      continue
    const data = await readImage(name)
    if (data)
      yield { path: `${folder}${slug}.images/${name}`, data }
    else if (uploaded.has(name))
      missing.push(`${folder}${slug} : ${name}`)
  }
}

async function* textEntries(folder: string, slug: string, raw: string, base: () => Promise<Base>, missing: string[]): AsyncGenerator<ArchiveEntry> {
  yield* downloadEntries(folder, slug, raw, base, missing)
  yield* otherImageEntries(folder, slug, raw, missing)
}

/** Stops the archive of a space that the operator suspended, or that the instance erased, whose decks would be missing. */
async function assertStillClosed(): Promise<void> {
  const { suspension, erased } = await useInstanceStores().spaces.state(currentSpace())
  if (erased)
    throw new Error('The space is erased during its download')
  if (suspension !== null)
    throw new Error('The space is suspended during its download')
}

/** The entries of the archive of the current space, which reads one deck at a time: its published text, and its draft when it differs. */
async function* spaceEntries(names: Names): AsyncGenerator<ArchiveEntry> {
  const { archive, catalog } = useStores()
  const missing: string[] = []
  for (const { slug, trashed, publishedVersionId } of await archive.list()) {
    await assertStillClosed()
    const folder = trashed ? `${names.trash}/` : ''
    const published = publishedVersionId === null ? null : (await catalog.versionTexts([publishedVersionId]))[0]?.raw ?? null
    const draft = await currentDraftText(slug)
    if (published !== null)
      yield* textEntries(folder, slug, published, () => textBase({ published }), missing)
    if (draft !== null && draft !== published)
      yield* textEntries(`${folder}${names.drafts}/`, slug, draft, () => textBase({ published, draft }), missing)
  }
  await assertStillClosed()
  if (missing.length)
    yield { path: names.missing, data: encoder.encode(`${missing.join('\n')}\n`) }
}

function* pieces(chunks: Uint8Array[]): Generator<Uint8Array> {
  for (const chunk of chunks) {
    for (let at = 0; at < chunk.length; at += PIECE_BYTES)
      yield chunk.subarray(at, at + PIECE_BYTES)
  }
}

async function* spaceBytes(names: Names): AsyncGenerator<Uint8Array> {
  const zip = zipWriter()
  for await (const entry of spaceEntries(names))
    yield* pieces(zip.add(entry))
  yield* pieces(zip.end())
}

/**
 * Sends the archive of a space, written while it is read, and resolves once the
 * sending ends. A browser that leaves, or stops reading for `STALLED_AFTER_MS`,
 * ends the reading. An error breaks the connection too, so that the browser
 * shows a failed download, and rejects.
 */
export async function sendSpaceArchive(space: number, locale: string | undefined, response: Writable): Promise<void> {
  const bytes = spaceBytes(locale === 'en' ? NAMES.en : NAMES.fr)
  let stalled: ReturnType<typeof setTimeout> | undefined
  // A stream calls its iterator outside the request: each reading enters the space again.
  const reading: AsyncIterableIterator<Uint8Array> = {
    async next() {
      clearTimeout(stalled)
      const piece = await withSpace(space, () => bytes.next())
      stalled = setTimeout(() => response.destroy(), STALLED_AFTER_MS)
      return piece
    },
    return: () => withSpace(space, () => bytes.return(undefined)),
    [Symbol.asyncIterator]() {
      return this
    },
  }
  try {
    await pipeline(Readable.from(reading, { objectMode: false }), response)
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE')
      throw error
  }
  finally {
    clearTimeout(stalled)
  }
}
