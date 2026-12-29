import type { SpaceStores } from '../../layers/studio/server/db/ports'
import type { PostgresDb } from '../../layers/studio/server/db/postgres/index'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzleSpaceTransaction, nodePostgresSpaceTransaction } from '../../layers/studio/server/db/postgres/index'
import { markdownToYDocUpdate } from '../../layers/studio/shared/collab/ydoc'
import { ADAPTERS, freshNodePostgres, NOW, PGLITE_TIMEOUT, useAdapter } from './helpers/adapters'

const [SQLITE, PGLITE] = ['sqlite', 'pglite'].map(name => ADAPTERS.find(adapter => adapter.name === name)!)

/**
 * Each case writes through the stores of a second space, then reads the row
 * there and misses it from the first space, the one the migrations create.
 */
const CASES: { store: string, write: (stores: SpaceStores) => Promise<unknown>, read: (stores: SpaceStores) => Promise<unknown>, empty: unknown }[] = [
  {
    store: 'content',
    write: stores => stores.content.writer.save({ slug: 'deck', raw: '# Deck', actor: 'unknown', accessFromText: true }),
    read: stores => stores.content.source.load('deck'),
    empty: null,
  },
  { store: 'versionHistory', write: publish, read: stores => stores.versionHistory.list('deck'), empty: [] },
  { store: 'deckMeta', write: publish, read: stores => stores.deckMeta.listManaged(), empty: [] },
  {
    store: 'deckDirectory',
    write: async (stores) => {
      await publish(stores)
      await stores.deckMeta.update('deck', { alias: 'deck-alias' })
    },
    read: stores => stores.deckDirectory.list(),
    empty: [],
  },
  { store: 'catalog', write: publish, read: stores => stores.catalog.publishedDecks(), empty: [] },
  { store: 'archive', write: publish, read: stores => stores.archive.decks(), empty: [] },
  { store: 'projects', write: stores => stores.projects.create({ title: 'Atelier' }), read: stores => stores.projects.slugExists('atelier'), empty: false },
  { store: 'projectDirectory', write: stores => stores.projects.create({ title: 'Atelier' }), read: stores => stores.projectDirectory.list(), empty: [] },
  {
    store: 'deckGrants',
    write: async (stores) => {
      await publish(stores)
      await stores.deckGrants.set('deck', 1, 'editor', 'unknown')
    },
    read: stores => stores.deckGrants.listForUser(1),
    empty: new Map(),
  },
  {
    store: 'projectGrants',
    write: async (stores) => {
      await stores.projects.create({ title: 'Atelier' })
      await stores.projectGrants.set('atelier', 1, 'editor', 'unknown')
    },
    read: stores => stores.projectGrants.listForUser(1),
    empty: new Map(),
  },
  {
    store: 'comments',
    async write(stores) {
      await publish(stores)
      const [version] = await stores.versionHistory.list('deck')
      return stores.comments.createThread({ deckSlug: 'deck', versionId: version!.id, versionNumber: 1, slideIndexH: 0, slideIndexV: 0, slideSlug: null, slideTitle: null, frameIndex: null, frameKind: null, frameSrc: null, frameLabel: null, xRatio: 0.5, yRatio: 0.5, body: 'Note', authorUserId: 1, authorLogin: 'alice', at: NOW }, 10)
    },
    read: stores => stores.comments.listForDeck('deck'),
    empty: [],
  },
  { store: 'members', write: stores => stores.members.setRole(1, 'editor'), read: stores => stores.members.list(), empty: [] },
  { store: 'drafts', write: stores => stores.drafts.create('deck', markdownToYDocUpdate('# Draft')), read: stores => stores.drafts.load('deck'), empty: null },
  {
    store: 'snapshots',
    write: async (stores) => {
      await publish(stores)
      await stores.snapshots.add('deck', { raw: '# Snapshot', authors: ['unknown'], at: NOW })
    },
    read: stores => stores.snapshots.list('deck'),
    empty: [],
  },
  {
    store: 'mediaIndex',
    write: async (stores) => {
      await publish(stores)
      await stores.mediaIndex.record('deck', ['images/a.png'])
    },
    read: stores => stores.mediaIndex.decksFor('images/a.png'),
    empty: [],
  },
  {
    store: 'rewrites',
    write: stores => stores.rewrites.rewrite(() => ({}), { migration: 'in-the-second-space' }),
    read: async stores => [...await stores.rewrites.appliedMigrations()],
    empty: [],
  },
]

function publish(stores: SpaceStores) {
  return stores.content.writer.save({ slug: 'deck', raw: '# Deck', actor: 'unknown', accessFromText: true })
}

describe('the stores of two spaces (pglite)', () => {
  const db = useAdapter(PGLITE)
  let second: SpaceStores

  beforeEach(async () => {
    // An account of the instance, member of no space.
    await db.instance.accounts.upsertOnLogin({ id: 1, login: 'alice' })
    second = db.inSpace(await db.addSpace())
  })

  it.each(CASES)('$store writes in its space only', async ({ write, read, empty }) => {
    await write(second)

    expect(await read(second)).not.toEqual(empty)
    expect(await read(db.stores)).toEqual(empty)
  })

  it.each(CASES)('$store holds the same names in two spaces', async ({ write, read, empty }) => {
    await write(db.stores)
    await write(second)

    expect(await read(db.stores)).not.toEqual(empty)
    expect(await read(second)).not.toEqual(empty)
  })

  it('answers isWritable without a promise', () => {
    expect(second.drafts.isWritable()).toBe(true)
    expect(second.content.writer.isWritable()).toBe(true)
  })
})

describe('the transaction of a call in a space', () => {
  const driver = vi.fn()
  const transactions = [
    nodePostgresSpaceTransaction({ connect: driver } as unknown as Parameters<typeof nodePostgresSpaceTransaction>[0], { _: {} } as PostgresDb),
    drizzleSpaceTransaction({ transaction: driver } as unknown as PostgresDb),
  ]

  it.each([0, -1, 1.5, Number.NaN, 2 ** 53, '1\', true) --'])('refuses the space %s before it reaches the database', async (spaceId) => {
    for (const transaction of transactions)
      await expect(transaction(spaceId as number, async () => {})).rejects.toThrow(/needs the id of a space/)
    expect(driver).not.toHaveBeenCalled()
  })
})

describe('the transaction of a call in a space on node-postgres', () => {
  const OPEN = 'begin; select set_config(\'vignettes.space\', \'2\', true)'

  /** A pool of one client that logs its queries and its release, and fails the query `failing`. */
  function poolLogging(failing?: string) {
    const log: string[] = []
    const client = {
      async query(text: string) {
        log.push(text)
        if (text === failing)
          throw new Error(`${text} failed`)
        return { rows: [] }
      },
      release: () => log.push('release'),
    }
    const pool = { connect: async () => client } as unknown as Parameters<typeof nodePostgresSpaceTransaction>[0]
    return { log, transaction: nodePostgresSpaceTransaction(pool, { _: {} } as PostgresDb) }
  }

  it('commits the work, then releases the client', async () => {
    const { log, transaction } = poolLogging()
    expect(await transaction(2, async () => {
      log.push('work')
      return 'result'
    })).toBe('result')
    expect(log).toEqual([OPEN, 'work', 'commit', 'release'])
  })

  it('rolls back a work that fails, then releases the client', async () => {
    const { log, transaction } = poolLogging()
    await expect(transaction(2, async () => {
      log.push('work')
      throw new Error('work failed')
    })).rejects.toThrow('work failed')
    expect(log).toEqual([OPEN, 'work', 'rollback', 'release'])
  })

  it('rolls back an opening query that fails, then releases the client', async () => {
    const { log, transaction } = poolLogging(OPEN)
    await expect(transaction(2, async () => log.push('work'))).rejects.toThrow(`${OPEN} failed`)
    expect(log).toEqual([OPEN, 'rollback', 'release'])
  })

  it('runs the queries of the stores in the transaction, so in their space', async () => {
    const { inSpace, close } = await freshNodePostgres()
    await inSpace(2).projects.create({ title: 'Atelier' })
    await expect(inSpace(2).projects.slugExists('atelier')).resolves.toBe(true)
    await expect(inSpace(1).projects.slugExists('atelier')).resolves.toBe(false)
    await close()
  }, PGLITE_TIMEOUT)
})

describe('the single space of SQLite', () => {
  const db = useAdapter(SQLITE)

  it('refuses a second space', async () => {
    await expect(db.addSpace()).rejects.toThrow(/single space/)
    expect(() => db.inSpace(2)).toThrow(/no space 2/)
  })
})
