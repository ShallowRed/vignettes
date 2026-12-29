import type { ArchivedDeck, ContentArchive } from '../../layers/studio/server/db/ports.ts'
import type { Author } from '../../layers/studio/shared/presentations/authors.ts'
import type { Instance } from './instance.ts'
import { isDeckSlug } from '@vignettes/core/deck'
import { callInstance } from './instance.ts'

/** A deck as `GET /api/content/decks` gives it: its catalog axes and its published markdown. */
export type PulledDeck = Pick<ArchivedDeck, 'slug' | 'title' | 'status' | 'lifecycle' | 'project' | 'theme' | 'alias' | 'frozenBundle' | 'raw'>

/** A pulled deck that has a published version. */
export type PublishedPulledDeck = PulledDeck & { raw: string }

export function isPublished(deck: PulledDeck | null): deck is PublishedPulledDeck {
  return deck?.raw != null
}

/** The decks of these slugs on the instance, in their order; null for a slug the instance does not serve. */
export function readPulledDecks(instance: Instance, slugs: string[]): Promise<(PulledDeck | null)[]> {
  return callInstance<(PulledDeck | null)[]>(instance, `/api/content/decks?slugs=${slugs.map(encodeURIComponent).join(',')}`)
}

/** The alias and the bundle each name a path segment of `/p/` or `/frozen/`. */
export function hasSafeNames(deck: Pick<PulledDeck, 'alias' | 'frozenBundle'>): boolean {
  return [deck.alias, deck.frozenBundle].every(name => name == null || isDeckSlug(name))
}

/**
 * Writes a pulled deck into a database: its catalog axes, then its markdown as
 * a new published version. `project` is the folder the deck lands in, null when
 * that database lacks the instance's folder.
 */
export async function writePulledDeck(
  archive: ContentArchive,
  deck: PublishedPulledDeck,
  { project, by, at }: { project: string | null, by: Author, at: Date },
): Promise<void> {
  await archive.apply([
    {
      kind: 'deck',
      slug: deck.slug,
      axes: {
        title: deck.title,
        status: deck.status,
        lifecycle: deck.lifecycle,
        project,
        theme: deck.theme,
        alias: deck.alias,
        frozenBundle: deck.frozenBundle,
      },
    },
    { kind: 'version', slug: deck.slug, raw: deck.raw },
  ], { by, at })
}
