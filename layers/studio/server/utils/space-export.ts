import type { Writable } from 'node:stream'
import type { ArchiveNames } from '../space-archive/entries'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { zipWriter } from '@vignettes/archive'
import { ARCHIVE_NAMES, spaceEntries } from '../space-archive/entries'
import { currentDraftText } from './collab'
import { serverConfig } from './config'
import { useInstanceStores, useStores } from './db'
import { readMedia } from './media-store'
import { currentSpace, withSpace } from './space'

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

/** Stops the archive of a space that the operator suspended, or that the instance erased, whose decks would be missing. */
async function assertStillClosed(): Promise<void> {
  const { suspension, erased } = await useInstanceStores().spaces.state(currentSpace())
  if (erased)
    throw new Error('The space is erased during its download')
  if (suspension !== null)
    throw new Error('The space is suspended during its download')
}

function* pieces(chunks: Uint8Array[]): Generator<Uint8Array> {
  for (const chunk of chunks) {
    for (let at = 0; at < chunk.length; at += PIECE_BYTES)
      yield chunk.subarray(at, at + PIECE_BYTES)
  }
}

/** The archive of the current space, with the text of each draft as an open editor has it. */
async function* spaceBytes(names: ArchiveNames): AsyncGenerator<Uint8Array> {
  const zip = zipWriter()
  const source = {
    space: currentSpace(),
    instance: serverConfig().origins.studio!,
    stores: useStores(),
    readImage: async (name: string) => (await readMedia(name))?.body,
    readDraft: currentDraftText,
    assertReadable: assertStillClosed,
  }
  for await (const entry of spaceEntries(source, names))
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
  const bytes = spaceBytes(locale === 'en' ? ARCHIVE_NAMES.en : ARCHIVE_NAMES.fr)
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
