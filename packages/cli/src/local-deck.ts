import type { DeckCheckRequest, DeckProblem, LocalImage } from '@vignettes/core/deck'
import { basename } from 'node:path'
import { checkDeck, checkDeckFiles, checkDeckWrite, deckCheckProblems, deckCheckRequests, withLocalImages } from '@vignettes/core/deck'
import { deckFolder, readDeck, readImage } from './files.ts'
import { readCheckAddresses } from './remote.ts'

/** A deck file as the command line reads it: its text, the text it sends to an instance, its images and its problems. */
export interface LocalDeck {
  file: string
  raw: string
  /** The text where each local image source is replaced by `/media/<name>`. */
  sent: string
  images: LocalImage[]
  /** The problems of `checkDeck`, `checkDeckFiles` and `checkDeckWrite`, in the order of the text. */
  problems: DeckProblem[]
  /** What the checks of the extensions ask for the deck (`deckCheckRequests`). */
  requests: DeckCheckRequest[]
}

/**
 * Reads a deck file and its local images, then checks the text, the images
 * and the text sent to an instance. A file that cannot be read stops the
 * command; an image that cannot be read is a problem of the deck.
 */
export async function readLocalDeck(file: string): Promise<LocalDeck> {
  const raw = await readDeck(file)
  const folder = await deckFolder(file)
  const { text: sent, unplaced, left, facts, images } = await withLocalImages(raw, path => readImage(folder, path))
  const problems = [...checkDeck(raw), ...checkDeckFiles(raw, facts)]
  for (const { value, line, column, length } of unplaced) {
    if (!problems.some(problem => problem.check === 'image-unplaced' && problem.line === line && problem.column === column))
      problems.push({ value, line, column, length, check: 'image-unplaced', severity: 'error' })
  }
  problems.push(...checkDeckWrite(sent, { slug: basename(file).replace(/\.md$/, ''), left }))
  return { file, raw, sent, images, problems: problems.sort((a, b) => a.line - b.line || a.column - b.column), requests: deckCheckRequests(raw) }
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
