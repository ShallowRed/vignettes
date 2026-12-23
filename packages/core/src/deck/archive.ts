import type { LocalImages } from './images.ts'
import { z } from 'zod'
import { BaseSchema } from '../digest.ts'
import { isImageNamed, isMediaName, MAX_MEDIA_BYTES, sniffImageType } from '../media.ts'
import { PULLED_MEDIA_FOLDER, pulledImageNames, withLocalImages, withPulledImages } from './images.ts'
import { deckFileSlug, isDeckSlug, MAX_DECK_LENGTH } from './source.ts'

/**
 * The archive of a deck (docs/decisions/0034-carry-a-deck-and-its-images-in-one-archive.md):
 * a zip file that holds at its root one `<slug>.md`, the description
 * `vignettes.json` and, when the deck has images, `media/<name>` for each
 * image under its media name. This module holds the layout and the passage
 * from an archive to a deck; `@vignettes/archive` encodes the zip.
 */

/** The version of the layout that `format` of the description names. */
export const ARCHIVE_FORMAT = 1
/** The description of an archive, at its root. */
export const ARCHIVE_DESCRIPTION = 'vignettes.json'

/** Whether a file holds the archive of a deck, by the extension of its name. */
export function isArchiveFileName(name: string): boolean {
  return /\.zip$/i.test(name)
}

export const MAX_ARCHIVE_MEGABYTES = 100
/** The largest archive file, and the largest sum of the bytes its entries decompress to. */
export const MAX_ARCHIVE_BYTES = MAX_ARCHIVE_MEGABYTES * 1024 * 1024
/** The most images an archive holds. */
export const MAX_ARCHIVE_IMAGES = 300
/** The largest deck file of an archive, in bytes: a UTF-8 character takes four at most. */
export const MAX_ARCHIVE_DECK_BYTES = 4 * MAX_DECK_LENGTH
/** The largest description of an archive, in bytes. */
export const MAX_ARCHIVE_DESCRIPTION_BYTES = 4 * 1024

/** Why an archive is refused. */
export type ArchiveProblem
  = | { problem: 'archive-too-large' }
    | { problem: 'archive-unreadable' }
    | { problem: 'too-many-images' }
    | { problem: 'entry-too-large', name: string }
    | { problem: 'unsafe-name', name: string }
    | { problem: 'duplicate-entry', name: string }
    | { problem: 'unknown-entry', name: string }
    | { problem: 'two-decks', name: string }
    | { problem: 'invalid-slug', name: string }
    | { problem: 'no-deck' }
    | { problem: 'deck-not-utf8' }
    | { problem: 'image-misnamed', name: string }
    | { problem: 'description-missing' }
    | { problem: 'description-invalid' }
    | { problem: 'origin-invalid' }
    | { problem: 'format-unknown' }

export function isArchiveProblem(value: unknown): value is ArchiveProblem {
  return typeof value === 'object' && value !== null && 'problem' in value
}

/**
 * The id of the first space of an instance: the one that a migration created
 * for the decks an instance already had, and that an address or an archive
 * without a space means.
 */
export const FIRST_SPACE = 1

const OriginSchema = BaseSchema.extend({
  /** The origin of the instance the text comes from: `https://slides.example`. */
  instance: z.string().refine(isOrigin),
  /** The id of the space of the deck, left out for the first space of the instance, so that an earlier version of the command line reads its archives. */
  space: z.int().positive().optional(),
  slug: z.string().refine(isDeckSlug),
}).strict()

const DescriptionSchema = z.strictObject({
  format: z.literal(ARCHIVE_FORMAT),
  origin: OriginSchema.optional(),
})

/** The description of an archive: the version of its layout and, for an archive downloaded from an instance, the version its text comes from. */
export type ArchiveDescription = z.infer<typeof DescriptionSchema>
/** The instance, the space, the slug and the base of the version the text of an archive comes from. */
export type ArchiveOrigin = z.infer<typeof OriginSchema>

function isOrigin(value: string): boolean {
  try {
    return new URL(value).origin === value
  }
  catch {
    return false
  }
}

/** Reads the text of `vignettes.json`. */
export function archiveDescription(text: string): ArchiveDescription | ArchiveProblem {
  let data: unknown
  try {
    data = JSON.parse(text)
  }
  catch {
    return { problem: 'description-invalid' }
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    return { problem: 'description-invalid' }
  if ((data as { format?: unknown }).format !== ARCHIVE_FORMAT)
    return 'format' in data ? { problem: 'format-unknown' } : { problem: 'description-invalid' }
  const parsed = DescriptionSchema.safeParse(data)
  if (parsed.success)
    return parsed.data
  return parsed.error.issues.every(issue => issue.path[0] === 'origin') ? { problem: 'origin-invalid' } : { problem: 'description-invalid' }
}

const MEDIA_FOLDER = `${PULLED_MEDIA_FOLDER}/`

/** An entry of an archive: its path from the root of the deck and its bytes. */
export interface ArchiveEntry {
  path: string
  data: Uint8Array
}

/** An image of a deck, under its media name. */
export interface ArchiveImage {
  name: string
  data: Uint8Array
}

/**
 * The entries of the archive of a deck: `<slug>.md`, whose text cites by
 * `media/<name>` each image that `pulledImageNames` retains among `images`,
 * `vignettes.json`, then those images, sorted by name. An image the text does
 * not cite stays out.
 */
export function deckArchiveEntries({ slug, raw, images, origin }: { slug: string, raw: string, images: readonly ArchiveImage[], origin?: ArchiveOrigin }): ArchiveEntry[] {
  const cited = new Set(pulledImageNames(raw))
  const kept = images.filter(image => cited.has(image.name)).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  const names = new Set(kept.map(image => image.name))
  const description: ArchiveDescription = { format: ARCHIVE_FORMAT, ...(origin && { origin }) }
  const encoder = new TextEncoder()
  return [
    { path: `${slug}.md`, data: encoder.encode(withPulledImages(raw, names)) },
    { path: ARCHIVE_DESCRIPTION, data: encoder.encode(`${JSON.stringify(description, null, 2)}\n`) },
    ...[...names].map(name => ({ path: `${PULLED_MEDIA_FOLDER}/${name}`, data: kept.find(image => image.name === name)!.data })),
  ]
}

/** The bound of an archive that this number of images or of bytes passes, before or after its file is written. */
export function archiveBoundsProblem({ images, bytes }: { images: number, bytes: number }): Extract<ArchiveProblem, { problem: 'too-many-images' | 'archive-too-large' }> | undefined {
  if (images > MAX_ARCHIVE_IMAGES)
    return { problem: 'too-many-images' }
  if (bytes > MAX_ARCHIVE_BYTES)
    return { problem: 'archive-too-large' }
  return undefined
}

/**
 * The images an archive of `raw` carries, among those `pulledImageNames`
 * retains, each read by its name: `left` counts those that stay out, because
 * `read` gives none, or bytes past `MAX_MEDIA_BYTES` or of another name. The
 * reading stops at the first bound the images pass.
 */
export async function archiveImages(raw: string, read: (name: string) => Promise<Uint8Array | undefined>): Promise<{ images: ArchiveImage[], left: number } | ArchiveProblem> {
  const names = pulledImageNames(raw)
  const images: ArchiveImage[] = []
  let bytes = 0
  let problem = archiveBoundsProblem({ images: names.length, bytes })
  for (const name of names) {
    if (problem)
      break
    const data = await read(name)
    if (!data || data.length > MAX_MEDIA_BYTES || !await isImageNamed(data, name))
      continue
    images.push({ name, data })
    bytes += data.length
    problem = archiveBoundsProblem({ images: names.length, bytes })
  }
  return problem ?? { images, left: names.length - images.length }
}

/** The bound that a written archive passes: a reading bounds its file, and the sum of the bytes of its entries. */
export function writtenArchiveProblem(entries: readonly ArchiveEntry[], file: Uint8Array): ArchiveProblem | undefined {
  const images = entries.filter(entry => entry.path.startsWith(MEDIA_FOLDER)).length
  return archiveBoundsProblem({ images, bytes: Math.max(file.length, entries.reduce((sum, entry) => sum + entry.data.length, 0)) })
}

/** What a written name of an archive holds, once its root folder is set aside. */
export type ArchiveEntryKind
  = | { kind: 'deck', path: string, slug: string }
    | { kind: 'description', path: string }
    | { kind: 'image', path: string, name: string }
    | { kind: 'ignored' }

/** The bound of the bytes an entry decompresses to; a reading decompresses no ignored entry. */
export function archiveEntryBound(entry: Exclude<ArchiveEntryKind, { kind: 'ignored' }>): number {
  switch (entry.kind) {
    case 'deck':
      return MAX_ARCHIVE_DECK_BYTES
    case 'description':
      return MAX_ARCHIVE_DESCRIPTION_BYTES
    case 'image':
      return MAX_MEDIA_BYTES
  }
}

/** Judges the written names of an archive one by one, in the order of the archive, then the archive once every name is read. */
export interface ArchiveLayout {
  entry: (written: string) => ArchiveEntryKind | ArchiveProblem
  end: () => { slug: string } | ArchiveProblem
}

/** Whether a written name is safe to judge: relative, with `/` alone between segments, no `.`, `..` or empty segment, and decoded without loss. */
function isSafeName(written: string): boolean {
  if (!written || written.startsWith('/') || /^[a-z]:/i.test(written) || written.includes('\\') || written.includes('�') || written.includes('\0'))
    return false
  const segments = (written.endsWith('/') ? written.slice(0, -1) : written).split('/')
  return segments.every(segment => segment !== '' && segment !== '.' && segment !== '..')
}

/** The entries a person who compresses a folder by hand adds, which a reading ignores: the folder `__MACOSX/` of the Finder and the `.DS_Store` files. */
function isSystemEntry(written: string): boolean {
  return written.split('/')[0] === '__MACOSX' || written.split('/').includes('.DS_Store')
}

/** The kind of a name read from the root of the deck, undefined for an unknown one. */
function entryKind(path: string): ArchiveEntryKind | undefined {
  if (path === ARCHIVE_DESCRIPTION)
    return { kind: 'description', path }
  if (path === MEDIA_FOLDER)
    return { kind: 'ignored' }
  if (path.startsWith(MEDIA_FOLDER) && isMediaName(path.slice(MEDIA_FOLDER.length)))
    return { kind: 'image', path, name: path.slice(MEDIA_FOLDER.length) }
  if (!path.includes('/') && path.endsWith('.md'))
    return { kind: 'deck', path, slug: deckFileSlug(path) }
  return undefined
}

/**
 * The layout of an archive, judged name by name before an entry decompresses:
 * one `<slug>.md` at the root with a valid slug, `vignettes.json`,
 * `media/<media name>` and the folder `media/`. A reading ignores the entries
 * of `__MACOSX/`, the `.DS_Store` files, and one root folder that holds every
 * other entry, named by the first entry outside `__MACOSX/` and the
 * `.DS_Store` files.
 */
export function deckArchiveLayout(): ArchiveLayout {
  const seen = new Set<string>()
  let root: string | undefined
  let deck: string | undefined
  let description = false
  let images = 0
  return {
    entry(written) {
      if (!isSafeName(written))
        return { problem: 'unsafe-name', name: written }
      if (seen.has(written))
        return { problem: 'duplicate-entry', name: written }
      seen.add(written)
      if (isSystemEntry(written))
        return { kind: 'ignored' }
      if (root === undefined) {
        const first = written.split('/')[0]!
        root = entryKind(written) || first === PULLED_MEDIA_FOLDER ? '' : `${first}/`
      }
      if (!written.startsWith(root))
        return { problem: 'unknown-entry', name: written }
      const path = written.slice(root.length)
      if (!path)
        return { kind: 'ignored' }
      const kind = entryKind(path)
      if (!kind)
        return { problem: 'unknown-entry', name: written }
      if (kind.kind === 'deck') {
        if (deck !== undefined)
          return { problem: 'two-decks', name: written }
        if (!isDeckSlug(kind.slug))
          return { problem: 'invalid-slug', name: written }
        deck = kind.slug
      }
      else if (kind.kind === 'description') {
        description = true
      }
      else if (kind.kind === 'image' && ++images > MAX_ARCHIVE_IMAGES) {
        return { problem: 'too-many-images' }
      }
      return kind
    },
    end() {
      if (deck === undefined)
        return { problem: 'no-deck' }
      if (!description)
        return { problem: 'description-missing' }
      return { slug: deck }
    },
  }
}

/**
 * A path of the text, relative to the root of the deck, with its `.` and `..`
 * segments resolved; undefined when it goes above the root, even to come back.
 */
function normalizedPath(path: string): string | undefined {
  const segments: string[] = []
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.')
      continue
    if (segment === '..') {
      if (!segments.length)
        return undefined
      segments.pop()
    }
    else {
      segments.push(segment)
    }
  }
  return segments.join('/')
}

/**
 * The deck that the text and the images of an archive hold, as an instance
 * receives it: `images` are the entries of `media/`, by their path from the
 * root of the deck. Each image has to be named by the digest of its bytes. Each
 * local image source of the text is read from the entry its path reaches,
 * its `.` and `..` resolved: a path without an entry is `missing`, one that
 * goes above the root `outside`. The type of an image is the one its bytes show.
 */
export async function deckFromArchive(text: string, images: readonly ArchiveEntry[]): Promise<LocalImages | ArchiveProblem> {
  for (const { path, data } of images) {
    if (!await isImageNamed(data, path.slice(MEDIA_FOLDER.length)))
      return { problem: 'image-misnamed', name: path }
  }
  const byPath = new Map(images.map(image => [image.path, image.data]))
  return withLocalImages(text, async (source) => {
    const path = normalizedPath(source)
    if (path === undefined)
      return { state: 'outside' }
    const data = byPath.get(path)
    if (!data)
      return { state: 'missing' }
    const type = sniffImageType(data)
    return { state: 'read', bytes: data.length, ...(type && { type }), data }
  })
}
