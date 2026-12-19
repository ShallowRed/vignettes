import type { ArchiveProblem, ImageSource } from '@vignettes/core/deck'
import type { useSandboxDeck } from './useSandboxDeck'
import type { NextDeck, ReplaceProblem, useSandboxMedia } from './useSandboxMedia'
import { archiveImages, deckArchiveEntries, deckFromArchive, deckImageSources, isArchiveFileName, isArchiveProblem, isDeckSlug, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_DECK_BYTES, MAX_DECK_LENGTH, pulledImageNames, slugifyDeck, splitFrontmatter, writtenArchiveProblem } from '@vignettes/core/deck'
import { mediaNamesIn } from '@vignettes/core/media'
import { saveFile } from '@vignettes/nuxt/save-file'

/** Why the sandbox does not open a file, besides what an archive refuses. `archive-reader`: the page could not load the code that reads an archive. */
export const SANDBOX_FILE_PROBLEMS = ['file-type', 'file-unreadable', 'archive-reader', 'deck-empty', 'deck-too-long', 'reader', 'storage', 'unexpected'] as const
export interface SandboxOwnProblem { problem: typeof SANDBOX_FILE_PROBLEMS[number] }
export type SandboxFileProblem = ArchiveProblem | ReplaceProblem | SandboxOwnProblem

/** Whether the site words the problem itself; the editor words those of an archive (`archiveRefusal`). */
export function isSandboxProblem(problem: SandboxFileProblem): problem is SandboxOwnProblem {
  return (SANDBOX_FILE_PROBLEMS as readonly string[]).includes(problem.problem)
}

/** The extensions of the files the sandbox opens, for the `accept` of a file chooser. */
export const DECK_FILE_EXTENSIONS = ['.md', '.markdown', '.zip']

/** Whether a file has the name of one the sandbox opens. */
export function isDeckFile({ name }: { name: string }): boolean {
  return DECK_FILE_EXTENSIONS.some(extension => name.toLowerCase().endsWith(extension))
}

/** The format of a deck file, by its name: the archive of a deck, or its text. */
export function deckFileFormat(name: string): 'md' | 'zip' {
  return isArchiveFileName(name) ? 'zip' : 'md'
}

interface SandboxArchiveOptions {
  deck: Pick<ReturnType<typeof useSandboxDeck>, 'text' | 'origin' | 'replace'>
  media: Pick<ReturnType<typeof useSandboxMedia>, 'read' | 'holds' | 'replaceWith'>
  /** The name of the file of a deck without a title. */
  untitled: string
}

// Loaded apart from the page, like the studio does.
const archive = () => import('@vignettes/archive')

// The front matter is read from the first character, and the editor shows this one as a dot.
const BYTE_ORDER_MARK = /^\uFEFF/

const isUploaded = ({ source }: ImageSource) => source.kind === 'uploaded'
const uploadedName = ({ value }: ImageSource) => [...mediaNamesIn(value)][0]!

/**
 * The files of the deck of the sandbox: `download` gives it to the person, and
 * `open` puts the deck of a file in its place. A file is a `.md`, or the
 * archive of a deck and its images (docs/decisions/0034-carry-a-deck-and-its-images-in-one-archive.md).
 */
export function useSandboxArchive({ deck, media, untitled }: SandboxArchiveOptions) {
  function fileName(raw: string): string {
    const origin = deck.origin()
    if (origin)
      return origin.slug
    const { title } = splitFrontmatter(raw).data
    const slug = slugifyDeck(typeof title === 'string' || typeof title === 'number' ? String(title) : '').slice(0, 80)
    return isDeckSlug(slug) ? slug : untitled
  }

  /** The archive of a text with its images, none past the bounds of an archive. */
  async function write(slug: string, raw: string) {
    const cited = new Set(pulledImageNames(raw))
    const kept = cited.size ? await media.read(cited).catch(() => new Map<string, Blob>()) : new Map<string, Blob>()
    const carried = await archiveImages(raw, async name => kept.has(name) ? new Uint8Array(await kept.get(name)!.arrayBuffer()) : undefined)
    const origin = deck.origin()
    if (isArchiveProblem(carried) || (!carried.images.length && !origin))
      return undefined
    const { writeDeckArchive } = await archive()
    const entries = deckArchiveEntries({ slug, raw, images: carried.images, origin })
    const file = writeDeckArchive(entries)
    return writtenArchiveProblem(entries, file) ? undefined : { file, names: new Set(carried.images.map(image => image.name)) }
  }

  /**
   * Gives the deck to the person as a file: its archive when it has images or
   * an origin, its `.md` otherwise, and when no archive can hold it. `left` names
   * the images of the text that stay out of the file, by their address, and
   * `unlinked` says that its origin does.
   */
  async function download(): Promise<{ name: string, left: string[], unlinked: boolean, tooLong: boolean }> {
    const raw = deck.text.value
    const slug = fileName(raw)
    const uploaded = deckImageSources(raw).filter(isUploaded)
    const written = uploaded.length || deck.origin() ? await write(slug, raw).catch(() => undefined) : undefined
    const name = `${slug}.${written ? 'zip' : 'md'}`
    saveFile(name, written
      ? new Blob([written.file as Uint8Array<ArrayBuffer>], { type: 'application/zip' })
      : new Blob([raw], { type: 'text/markdown' }))
    const left = uploaded.map(uploadedName).filter(image => !written?.names.has(image))
    return { name, left: [...new Set(left)].map(image => `/media/${image}`), unlinked: Boolean(deck.origin()) && !written, tooLong: raw.length > MAX_DECK_LENGTH }
  }

  async function read(file: File): Promise<NextDeck | SandboxFileProblem> {
    if (!isDeckFile(file))
      return { problem: 'file-type' }
    const zipped = deckFileFormat(file.name) === 'zip'
    if (file.size > (zipped ? MAX_ARCHIVE_BYTES : MAX_ARCHIVE_DECK_BYTES))
      return { problem: zipped ? 'archive-too-large' : 'deck-too-long' }
    const content = await file.arrayBuffer().catch(() => undefined)
    if (!content)
      return { problem: 'file-unreadable' }
    const bytes = new Uint8Array(content)
    if (!zipped) {
      try {
        return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), images: [] }
      }
      catch {
        return { problem: 'deck-not-utf8' }
      }
    }
    const reader = await archive().catch(() => undefined)
    if (!reader)
      return { problem: 'archive-reader' }
    const opened = await reader.readDeckArchive(bytes)
    if (isArchiveProblem(opened))
      return opened
    const carried = await deckFromArchive(opened.text.replace(BYTE_ORDER_MARK, ''), opened.entries)
    return isArchiveProblem(carried) ? carried : { text: carried.text, images: carried.images, origin: opened.description.origin }
  }

  /** Puts the deck of a file in the place of the one on the page. `missing` names the images of its text that the page has not. */
  async function open(file: File): Promise<{ missing: string[] } | SandboxFileProblem> {
    const next = await read(file)
    if ('problem' in next)
      return next
    if (!next.text.trim())
      return { problem: 'deck-empty' }
    if (next.text.length > MAX_DECK_LENGTH)
      return { problem: 'deck-too-long' }
    const sources = deckImageSources(next.text)
    const refused = await media.replaceWith(next, () => deck.replace(next.text, next.origin))
    if (refused)
      return refused
    const missing = sources.flatMap((image) => {
      if (image.source.kind === 'local')
        return image.source.path
      return isUploaded(image) && !media.holds(uploadedName(image)) ? `/media/${uploadedName(image)}` : []
    })
    return { missing: [...new Set(missing)] }
  }

  return {
    download,
    open,
    /** Puts the example in the place of the deck on the page. */
    restart: (example: string): Promise<SandboxFileProblem | undefined> => media.replaceWith({ text: example, images: [] }, () => deck.replace(example)),
    /** Loads what the two gestures need: a new version of the site takes the files of this one away from a page left open. */
    prepare: () => archive().catch(() => {}),
  }
}
