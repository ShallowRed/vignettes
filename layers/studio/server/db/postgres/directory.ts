import type { ProjectDirectory } from '#shared/projects'
import type { DeckDirectory, DeckDirectoryEntry } from '@vignettes/core/deck'
import type { PostgresDb } from './index.ts'
import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm'
import { folderFromRow } from '../../../shared/projects/folders.ts'
import { deckAliases, decks, projects } from './schema.ts'

type DeckRow = typeof decks.$inferSelect

/**
 * PostgreSQL adapters for the directory ports. A deck participates in the alias
 * directory once it has a canonical alias; historical paths live in
 * `deck_aliases`.
 */
export function createDbDirectory(db: PostgresDb): { decks: DeckDirectory, projects: ProjectDirectory } {
  /** The entries of these decks, whose historical aliases one query reads. */
  async function toEntries(rows: DeckRow[]): Promise<DeckDirectoryEntry[]> {
    const historical = rows.length ? await db.select({ alias: deckAliases.alias, slug: deckAliases.deckSlug }).from(deckAliases).where(inArray(deckAliases.deckSlug, rows.map(row => row.slug))) : []
    const aliases = Map.groupBy(historical, row => row.slug)
    return rows.map(row => ({
      alias: row.alias!,
      slug: row.slug,
      title: row.title,
      lifecycle: row.lifecycle as DeckDirectoryEntry['lifecycle'],
      frozenBundle: row.frozenBundle ?? undefined,
      aliases: aliases.get(row.slug)?.map(({ alias }) => alias),
    }))
  }

  async function liveDeck(slug: string): Promise<DeckRow | undefined> {
    const [row] = await db.select().from(decks).where(and(eq(decks.slug, slug), isNull(decks.deletedAt)))
    return row
  }

  return {
    decks: {
      async resolveAlias(alias) {
        // A trashed deck resolves to nothing, so its alias answers 404.
        const matches = await db.select().from(decks).where(and(or(eq(decks.alias, alias), eq(decks.slug, alias)), isNull(decks.deletedAt)))
        const direct = matches.find(row => row.alias === alias) ?? matches.find(row => row.slug === alias)
        if (direct?.alias)
          return (await toEntries([direct]))[0]!

        const [historical] = await db.select().from(deckAliases).where(eq(deckAliases.alias, alias))
        if (!historical)
          return null
        const deck = await liveDeck(historical.deckSlug)
        return deck?.alias ? (await toEntries([deck]))[0]! : null
      },

      async list() {
        return toEntries(await db.select().from(decks).where(and(isNotNull(decks.alias), isNull(decks.deletedAt))).orderBy(asc(decks.slug)))
      },
    },

    projects: {
      async list() {
        return (await db.select().from(projects).where(isNull(projects.deletedAt)).orderBy(asc(projects.order), asc(projects.title))).map(folderFromRow)
      },

      async resolve(slug) {
        const [row] = await db.select().from(projects).where(and(eq(projects.slug, slug), isNull(projects.deletedAt)))
        return row ? folderFromRow(row) : null
      },
    },
  }
}
