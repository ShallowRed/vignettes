import type { ReadingResults } from './reading-queue'
import type { VersionCache } from './version-cache'
import { readOutline } from './deck-reading'
import { currentSpace } from './space'
import { createVersionCache } from './version-cache'

type DeckOutline = ReadingResults['outline']

/** The time that the catalog or a frozen page waits for the outlines it lacks. */
const WAIT_MS = 1000

/**
 * The outline of each published version. A `deck_versions` row is immutable once
 * the boot-time data migrations have run, so an entry stays valid.
 */
const outlines = createVersionCache<DeckOutline>()

/** Reads the outline of a version, which stays after the request that asked for it. A text that cannot be read has none. */
async function read(id: number, raw: string): Promise<void> {
  const space = currentSpace()
  const outline = await readOutline(raw).catch(() => undefined)
  if (outline)
    outlines.set(id, outline, space)
}

/**
 * The outlines of the versions `ids`, whose missing texts `load` gives. The
 * thread reads them after the pages: a version without an outline after a
 * second is left out, and a later call finds it.
 */
export async function deckOutlines(ids: readonly number[], load: (missing: number[]) => Promise<{ id: number, raw: string }[]>): Promise<Pick<VersionCache<DeckOutline>, 'get'>> {
  const missing = ids.filter(id => !outlines.get(id))
  if (missing.length) {
    const readings = (await load(missing)).map(({ id, raw }) => read(id, raw))
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([Promise.all(readings), new Promise((resolve) => {
      timer = setTimeout(resolve, WAIT_MS)
    })])
    clearTimeout(timer)
  }
  return outlines
}

/** Keeps the outlines of the versions `published` of the current space, and forgets its others. */
export function keepOutlines(published: ReadonlySet<number>): void {
  outlines.keep(published)
}
