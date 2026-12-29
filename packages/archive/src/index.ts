import type { ArchiveDescription, ArchiveEntry, ArchiveEntryKind, ArchiveOrigin, ArchiveProblem } from '@vignettes/core/deck'
import type { UnzipFile, Zippable } from 'fflate'
import { ARCHIVE_DESCRIPTION, archiveDescription, archiveEntryBound, archiveImages, deckArchiveEntries, deckArchiveLayout, isArchiveProblem, MAX_ARCHIVE_BYTES, pulledImageNames, writtenArchiveProblem } from '@vignettes/core/deck'
import { Unzip, UnzipInflate, Zip, ZipDeflate, ZipPassThrough, zipSync } from 'fflate'

/**
 * The date of every entry of a written archive, so that a deck written twice
 * gives the same bytes: the first date of the zip format, read as local time by
 * fflate like the date of the entry.
 */
const ENTRY_DATE = '1980-01-01T00:00:00'

/**
 * The zip file of the entries of an archive (`deckArchiveEntries`), in their
 * order and without folder entries. The images, compressed already, are
 * stored as they are.
 */
export function writeDeckArchive(entries: readonly ArchiveEntry[]): Uint8Array {
  const files: Zippable = {}
  for (const { path, data } of entries)
    files[path] = [data, { level: path.endsWith('.md') || path === ARCHIVE_DESCRIPTION ? 6 : 0, mtime: ENTRY_DATE }]
  return zipSync(files)
}

/** A text of a deck to download. */
export interface DeckText {
  slug: string
  raw: string
  /** Where the text comes from, read for an archive only. */
  origin: () => Promise<ArchiveOrigin>
  /** An uploaded image by its name, undefined for one that the archive goes without. */
  read: (name: string) => Promise<Uint8Array | undefined>
}

/**
 * The file that carries a text of a deck and its uploaded images: its archive,
 * with the names of the images left out, which keep their address
 * `/media/<name>` in the text; or the text alone, because it cites no uploaded
 * image, because none of them answers, or because they pass the bounds of an archive.
 */
export type DeckFile
  = | { kind: 'archive', data: Uint8Array, missing: string[] }
    | { kind: 'text', reason: 'no-image-cited' | 'no-image-read' | 'too-large' }

export async function deckFile({ slug, raw, origin, read }: DeckText): Promise<DeckFile> {
  const cited = pulledImageNames(raw)
  if (!cited.length)
    return { kind: 'text', reason: 'no-image-cited' }
  const kept = await archiveImages(raw, read)
  if (isArchiveProblem(kept))
    return { kind: 'text', reason: 'too-large' }
  if (!kept.images.length)
    return { kind: 'text', reason: 'no-image-read' }
  const entries = deckArchiveEntries({ slug, raw, images: kept.images, origin: await origin() })
  const data = writeDeckArchive(entries)
  if (writtenArchiveProblem(entries, data))
    return { kind: 'text', reason: 'too-large' }
  const names = new Set(kept.images.map(image => image.name))
  return { kind: 'archive', data, missing: cited.filter(name => !names.has(name)) }
}

/** The largest zip file {@link zipWriter} writes: the format gives 32 bits to a position in the file. */
const MAX_ZIP_BYTES = 2 ** 32 - 1

/** Writes a zip file entry by entry, for a file too large to hold: each call returns the bytes it adds to the file. */
export function zipWriter(): { add: (entry: ArchiveEntry) => Uint8Array[], end: () => Uint8Array[] } {
  let chunks: Uint8Array[] = []
  let written = 0
  const zip = new Zip((error, chunk) => {
    if (error)
      throw error
    chunks.push(chunk)
  })
  const added = () => {
    const ready = chunks
    chunks = []
    written += ready.reduce((sum, chunk) => sum + chunk.length, 0)
    if (written > MAX_ZIP_BYTES)
      throw new Error('The files pass the 4 GB of a zip file')
    return ready
  }
  return {
    add({ path, data }) {
      const file = /\.(?:md|txt)$/.test(path) ? new ZipDeflate(path) : new ZipPassThrough(path)
      zip.add(file)
      file.push(data, true)
      return added()
    },
    end() {
      zip.end()
      return added()
    },
  }
}

/** The deck an archive holds: its slug, its text, its description and its images, by their path from the root of the deck. */
export interface ReadDeckArchive {
  slug: string
  text: string
  description: ArchiveDescription
  entries: ArchiveEntry[]
}

/**
 * The size of the chunks pushed to the decompressor: fflate decompresses a
 * pushed chunk at once, a deflated chunk of 16 KiB to about 16 MiB at most,
 * and the reading stops after the chunk where a bound is passed.
 */
const CHUNK_BYTES = 16 * 1024

/** Decodes a name the archive does not mark as UTF-8; a name that is not UTF-8 becomes U+FFFD, which the layout refuses. */
function decodeName(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  }
  catch {
    return '�'
  }
}

function joined(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const data = new Uint8Array(length)
  let at = 0
  for (const chunk of chunks) {
    data.set(chunk, at)
    at += chunk.length
  }
  return data
}

/**
 * Reads the archive of a deck. The archive is refused past
 * `MAX_ARCHIVE_BYTES` before it opens; it is pushed to the decompressor by
 * chunks, each name is judged by `deckArchiveLayout` as written, before its
 * content decompresses, and the reading stops as soon as an entry or the sum
 * of the decompressed bytes passes its bound, whatever size the entry
 * declares. `deckFromArchive` then checks the images.
 */
export async function readDeckArchive(bytes: Uint8Array): Promise<ReadDeckArchive | ArchiveProblem> {
  if (bytes.length > MAX_ARCHIVE_BYTES)
    return { problem: 'archive-too-large' }
  const layout = deckArchiveLayout()
  const read: { kind: ArchiveEntryKind, data?: Uint8Array }[] = []
  let problem: ArchiveProblem | undefined
  let total = 0
  let found = 0

  const onfile = (file: UnzipFile) => {
    if (problem)
      return
    found++
    const kind = layout.entry(file.name)
    if (isArchiveProblem(kind)) {
      problem = kind
      return
    }
    if (kind.kind === 'ignored')
      return
    const entry: { kind: ArchiveEntryKind, data?: Uint8Array } = { kind }
    read.push(entry)
    const bound = archiveEntryBound(kind)
    const chunks: Uint8Array[] = []
    let length = 0
    file.ondata = (error, chunk, final) => {
      if (problem)
        return
      if (error) {
        problem = { problem: 'archive-unreadable' }
        return
      }
      length += chunk.length
      total += chunk.length
      if (length > bound) {
        problem = { problem: 'entry-too-large', name: file.name }
        return
      }
      if (total > MAX_ARCHIVE_BYTES) {
        problem = { problem: 'archive-too-large' }
        return
      }
      chunks.push(chunk)
      if (final)
        entry.data = joined(chunks, length)
    }
    file.start()
  }

  const unzip = new Unzip(onfile)
  unzip.register(UnzipInflate)
  unzip.filenameDecoder = decodeName
  try {
    // The callbacks of `unzip.push` set `problem`, which stops the pushes.
    for (let at = 0; at < bytes.length; at += CHUNK_BYTES) {
      unzip.push(bytes.subarray(at, at + CHUNK_BYTES), at + CHUNK_BYTES >= bytes.length)
      if (problem)
        break
    }
  }
  catch {
    problem ??= { problem: 'archive-unreadable' }
  }
  if (problem)
    return problem
  if (!found || read.some(entry => !entry.data))
    return { problem: 'archive-unreadable' }
  const end = layout.end()
  if (isArchiveProblem(end))
    return end

  let text: string | undefined
  let description: ArchiveDescription | undefined
  const entries: ArchiveEntry[] = []
  for (const { kind, data } of read) {
    if (kind.kind === 'deck') {
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(data)
      }
      catch {
        return { problem: 'deck-not-utf8' }
      }
    }
    else if (kind.kind === 'description') {
      let json: string
      try {
        json = new TextDecoder('utf-8', { fatal: true }).decode(data)
      }
      catch {
        return { problem: 'description-invalid' }
      }
      const read = archiveDescription(json)
      if (isArchiveProblem(read))
        return read
      description = read
    }
    else if (kind.kind === 'image') {
      entries.push({ path: kind.path, data: data! })
    }
  }
  return { slug: end.slug, text: text!, description: description!, entries }
}
