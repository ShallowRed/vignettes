import type { ArchiveOrigin, DeckCheckRequest, DeckProblem, LocalImage, LocalImages } from '@vignettes/core/deck'
import { basename } from 'node:path'
import { readDeckArchive } from '@vignettes/archive'
import { checkDeck, checkDeckFiles, checkDeckWrite, deckCheckProblems, deckCheckRequests, deckFromArchive, isArchiveProblem, withLocalImages } from '@vignettes/core/deck'
import { deckFolder, readArchive, readDeck, readImage } from './files.ts'
import { archiveProblemMessage, CliError } from './messages.ts'
import { readCheckAddresses } from './remote.ts'

/** A deck file as the command line reads it: its text, the text it sends to an instance, its images and its problems. */
export interface LocalDeck {
  file: string
  /** The name of the file without `.md`, or the slug of an archive. */
  slug: string
  /** For an archive: the version its text comes from, as its description gives it. */
  origin?: ArchiveOrigin
  /** Whether the file is an archive, which keeps no state file. */
  archive: boolean
  raw: string
  /** The text where each local image source is replaced by `/media/<name>`. */
  sent: string
  images: LocalImage[]
  /** The problems of `checkDeck`, `checkDeckFiles` and `checkDeckWrite`, in the order of the text. */
  problems: DeckProblem[]
  /** What the checks of the extensions ask for the deck (`deckCheckRequests`). */
  requests: DeckCheckRequest[]
}

/** The slug of a deck file: its name without `.md`. */
export function deckFileSlug(file: string): string {
  return basename(file).replace(/\.md$/, '')
}

/** Whether a file given to the command is the archive of a deck, by its extension. */
export function isArchiveFile(file: string): boolean {
  return /\.zip$/i.test(file)
}

/**
 * Reads a deck file and its local images, or the archive of a deck, then
 * checks the text, the images and the text sent to an instance. A file that
 * cannot be read, or an archive that `readDeckArchive` or `deckFromArchive`
 * refuses, stops the command; an image that cannot be read is a problem of
 * the deck.
 */
export async function readLocalDeck(file: string): Promise<LocalDeck> {
  if (isArchiveFile(file))
    return readArchiveDeck(file)
  const raw = await readDeck(file)
  const folder = await deckFolder(file)
  return checkedDeck({ file, slug: deckFileSlug(file), archive: false, raw }, await withLocalImages(raw, path => readImage(folder, path)))
}

async function readArchiveDeck(file: string): Promise<LocalDeck> {
  const read = await readDeckArchive(await readArchive(file))
  if (isArchiveProblem(read))
    throw new CliError('archive-refused', file, archiveProblemMessage(read))
  const images = await deckFromArchive(read.text, read.entries)
  if (isArchiveProblem(images))
    throw new CliError('archive-refused', file, archiveProblemMessage(images))
  return checkedDeck({ file, slug: read.slug, archive: true, ...(read.description.origin && { origin: read.description.origin }), raw: read.text }, images)
}

/** The deck read, with the problems of `checkDeck`, `checkDeckFiles` and `checkDeckWrite`. */
function checkedDeck(deck: Pick<LocalDeck, 'file' | 'slug' | 'origin' | 'archive' | 'raw'>, { text: sent, unplaced, left, facts, images }: LocalImages): LocalDeck {
  const { raw, slug } = deck
  const problems = [...checkDeck(raw), ...checkDeckFiles(raw, facts)]
  for (const { value, line, column, length } of unplaced) {
    if (!problems.some(problem => problem.check === 'image-unplaced' && problem.line === line && problem.column === column))
      problems.push({ value, line, column, length, check: 'image-unplaced', severity: 'error' })
  }
  problems.push(...checkDeckWrite(sent, { slug, left }))
  return { ...deck, sent, images, problems: problems.sort((a, b) => a.line - b.line || a.column - b.column), requests: deckCheckRequests(raw) }
}

/**
 * The decks with the problems the checks of the extensions find, after one
 * read of the addresses all the decks name (`readCheckAddresses`).
 */
export async function withCheckProblems(decks: readonly LocalDeck[], fetcher?: typeof fetch): Promise<LocalDeck[]> {
  const reads = await readCheckAddresses(decks.flatMap(deck => deck.requests.flatMap(request => request.addresses)), fetcher)
  return decks.map(deck => ({
    ...deck,
    problems: [...deck.problems, ...deckCheckProblems(deck.requests, reads)].sort((a, b) => a.line - b.line || a.column - b.column),
  }))
}
