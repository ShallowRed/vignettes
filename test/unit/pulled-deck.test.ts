import type { PublishedPulledDeck } from '../../scripts/lib/pulled-deck'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, singleSpace } from '../../layers/studio/server/db/open'
import { hasSafeNames, readPulledDecks, writePulledDeck } from '../../scripts/lib/pulled-deck'

const deck: PublishedPulledDeck = {
  slug: 'bilan',
  title: 'Bilan',
  status: 'published',
  lifecycle: 'live',
  project: 'equipe',
  theme: 'dsfr',
  alias: 'bilan-2026',
  frozenBundle: null,
  raw: '---\ntitle: Bilan\n---\n\n# Bilan\n\nTexte publié, avec un espace final \n',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('readPulledDecks', () => {
  it('asks the content route for the slugs with the content token', async () => {
    const send = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify([deck, null])))
    vi.stubGlobal('fetch', send)
    const pulled = await readPulledDecks({ url: 'https://instance.test', token: 'content-token' }, ['bilan', 'absent'])
    expect(pulled).toEqual([deck, null])
    const [url, init] = send.mock.calls[0]!
    expect(url).toBe('https://instance.test/api/content/decks?slugs=bilan,absent')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer content-token')
  })
})

describe('hasSafeNames', () => {
  it('accepts names that make a path segment, and refuses the others', () => {
    expect(hasSafeNames({ alias: 'bilan-2026', frozenBundle: null })).toBe(true)
    expect(hasSafeNames({ alias: null, frozenBundle: null })).toBe(true)
    expect(hasSafeNames({ alias: '../bilan', frozenBundle: null })).toBe(false)
    expect(hasSafeNames({ alias: 'bilan', frozenBundle: 'bilan/v2' })).toBe(false)
  })
})

describe('writePulledDeck', () => {
  let dir: string | undefined

  afterEach(() => {
    if (dir)
      rmSync(dir, { recursive: true, force: true })
  })

  it('writes the deck into a new database, which serves the text as published', async () => {
    dir = mkdtempSync(join(tmpdir(), 'pulled-deck-'))
    const database = await openDatabase({ driver: 'sqlite', path: join(dir, 'build.db') })
    await database.migrateSchema()
    await database.migrateData()
    const { archive } = database.inSpace(await singleSpace(database))
    await writePulledDeck(archive, deck, { project: null, by: 'unknown', at: new Date() })
    const [row] = await archive.decks()
    await database.close()
    expect(row).toMatchObject({ slug: 'bilan', alias: 'bilan-2026', theme: 'dsfr', lifecycle: 'live', project: null, raw: deck.raw })
  })
})
