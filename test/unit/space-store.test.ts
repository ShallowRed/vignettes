import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { asAccount, enterSpace, postgresInstanceStores } from '../../layers/studio/server/db/postgres/index'
import { spaceMembers } from '../../layers/studio/server/db/postgres/schema'
import { isSpaceName } from '../../layers/studio/shared/origins/space-address'
import { ADAPTERS, freshPglite, PGLITE_TIMEOUT, seedUser, useAdapter } from './helpers/adapters'

describe.each(ADAPTERS)('space store ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const store = () => db.instance.spaces
  const first = (slug: string) => ({ id: 1, slug, name: 'Default', kind: 'team', publishes: true, suspension: null, closing: null, deckLimit: null, textLimitBytes: null, mediaLimitBytes: null })
  const names = async () => (await db.rows.select('spaceNames')).map(row => [row.name, row.spaceId]).toSorted()

  it('finds a space by the name the migration gave it', async () => {
    await expect(store().bySlug('default')).resolves.toEqual(first('default'))
    await expect(store().bySlug('nobody')).resolves.toBeNull()
  })

  it('finds a renamed space by each name it has had, and gives its current one', async () => {
    await store().rename(1, 'atelier')
    await store().rename(1, 'studio-lilas')

    for (const name of ['default', 'atelier', 'studio-lilas'])
      await expect(store().bySlug(name)).resolves.toEqual(first('studio-lilas'))
    await expect(store().list()).resolves.toEqual([first('studio-lilas')])
  })

  it('changes the title of a space only when it is given', async () => {
    await store().rename(1, 'atelier', 'Atelier')
    await store().rename(1, 'studio-lilas')
    await expect(store().list()).resolves.toEqual([{ id: 1, slug: 'studio-lilas', name: 'Atelier', kind: 'team', publishes: true, suspension: null, closing: null, deckLimit: null, textLimitBytes: null, mediaLimitBytes: null }])

    await store().rename(1, 'studio-lilas', 'Studio des lilas')
    await expect(store().list()).resolves.toEqual([{ id: 1, slug: 'studio-lilas', name: 'Studio des lilas', kind: 'team', publishes: true, suspension: null, closing: null, deckLimit: null, textLimitBytes: null, mediaLimitBytes: null }])
  })

  it('gives back to a space a name it has had', async () => {
    await store().rename(1, 'atelier')
    await store().rename(1, 'studio-lilas')
    await store().rename(1, 'atelier')

    await expect(store().bySlug('studio-lilas')).resolves.toEqual(first('atelier'))
    await expect(names()).resolves.toEqual([['atelier', 1], ['default', 1], ['studio-lilas', 1]])
  })

  it('refuses a name no space takes, and writes nothing', async () => {
    for (const name of ['', 'Atelier', '-atelier', 'login', 'default']) {
      await expect(store().rename(1, name)).rejects.toThrow(/not a name a space takes/)
      await expect(store().create({ slug: name, name: 'Atelier' })).rejects.toThrow(/not a name a space takes/)
    }
    await expect(names()).resolves.toEqual([['default', 1]])
  })
})

describe('the names of several spaces (pglite)', () => {
  const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
  const store = () => db.instance.spaces

  it('records the name of a new space', async () => {
    const atelier = await store().create({ slug: 'atelier', name: 'Atelier' })
    expect(atelier).toEqual({ id: 2, slug: 'atelier', name: 'Atelier', kind: 'team', publishes: false, suspension: null, closing: null, deckLimit: 300, textLimitBytes: 500 * 1024 ** 2, mediaLimitBytes: 1024 ** 3 })
    await expect(store().bySlug('atelier')).resolves.toEqual(atelier)
  })

  it('never gives a name of a space, current or earlier, to another', async () => {
    const atelier = await store().create({ slug: 'atelier', name: 'Atelier' })
    await store().rename(atelier.id, 'studio')

    for (const name of ['atelier', 'studio']) {
      await expect(store().rename(1, name)).rejects.toThrow(/belongs to another space/)
      await expect(store().create({ slug: name, name: 'Other' })).rejects.toThrow(/belongs to another space/)
    }
    await expect(store().list()).resolves.toEqual([{ id: 1, slug: 'default', name: 'Default', kind: 'team', publishes: true, suspension: null, closing: null, deckLimit: null, textLimitBytes: null, mediaLimitBytes: null }, { ...atelier, slug: 'studio' }])
  })
})

describe('the name and the address an owner gives (pglite)', () => {
  const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)
  const store = () => db.instance.spaces
  const OWNER = 7
  const current = async (id: number) => (await store().list()).filter(space => space.id === id).map(({ slug, name }) => [slug, name])[0]

  beforeEach(async () => {
    await seedUser(db.rows, OWNER, 'eve', { role: 'owner' })
  })

  it('changes the title alone, or both, and keeps the earlier address', async () => {
    await expect(store().edit(1, OWNER, { title: 'Lilas' })).resolves.toBe(true)
    await expect(current(1)).resolves.toEqual(['default', 'Lilas'])
    await expect(store().edit(1, OWNER, { title: 'Studio', slug: 'studio' })).resolves.toBe(true)
    await store().edit(1, OWNER, { title: 'Studio', slug: 'atelier' })
    await expect(store().bySlug('studio')).resolves.toMatchObject({ id: 1, slug: 'atelier', name: 'Studio' })
  })

  it('takes four names, the one of the migration apart, then the earlier ones alone', async () => {
    for (const slug of ['un', 'deux', 'trois', 'quatre'])
      await store().edit(1, OWNER, { title: 'Lilas', slug })
    await expect(store().edit(1, OWNER, { title: 'Autre', slug: 'cinq' })).rejects.toThrow(/as many names/)
    await expect(current(1)).resolves.toEqual(['quatre', 'Lilas'])
    await expect(store().bySlug('cinq')).resolves.toBeNull()
    await expect(store().edit(1, OWNER, { title: 'Lilas', slug: 'deux' })).resolves.toBe(true)
    await expect(current(1)).resolves.toEqual(['deux', 'Lilas'])
    // The command of the operator has no such limit.
    await store().rename(1, 'cinq')
    await expect(current(1)).resolves.toEqual(['cinq', 'Lilas'])
  })

  it('writes nothing for a name of another space, a name no space takes, or an account that owns the space no longer', async () => {
    const other = await store().create({ slug: 'atelier', name: 'Atelier' })
    await store().rename(other.id, 'galerie')
    for (const slug of ['atelier', 'galerie'])
      await expect(store().edit(1, OWNER, { title: 'Autre', slug })).rejects.toThrow(/belongs to another space/)
    await expect(store().edit(1, OWNER, { title: 'Autre', slug: 'login' })).rejects.toThrow(/not a name a space takes/)
    await expect(store().edit(other.id, OWNER, { title: 'Autre', slug: 'pris' })).resolves.toBe(false)
    await expect(store().bySlug('pris')).resolves.toBeNull()
    await expect(current(1)).resolves.toEqual(['default', 'Default'])
  })
})

describe.each(ADAPTERS)('the setting that lets a space publish ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const spaces = () => db.instance.spaces
  const access = async () => (await db.rows.select('decks')).map(row => [row.slug, row.status, row.accessPasswordHash, row.managed])

  beforeEach(async () => {
    const at = { createdAt: new Date(0), updatedAt: new Date(0) }
    const deck = { title: 'Talk', status: 'semi-private', accessPasswordHash: 'hash', managed: true, ...at }
    await db.rows.insert('decks', { slug: 'locked', ...deck })
    await db.rows.insert('decks', { slug: 'trashed', ...deck, deletedAt: new Date(0) })
    await db.stores.content.writer.save({ slug: 'legacy', raw: '---\nstatus: public\n---\n\n# Legacy', actor: 'unknown', accessFromText: true })
    await db.rows.update('decks', { managed: false }, { slug: 'legacy' })
    await db.rows.insert('decks', { slug: 'draft', title: 'Draft', status: 'private', managed: false, ...at })
  })

  it('leaves the rows of the decks when it closes, and turns each deck private when it opens again', async () => {
    const before = await access()
    await expect(spaces().publishes(1)).resolves.toBe(true)
    await expect(spaces().setPublishes(1, true)).resolves.toBe(false)
    await expect(spaces().setPublishes(1, false)).resolves.toBe(true)
    await expect(spaces().publishes(1)).resolves.toBe(false)
    await expect(access()).resolves.toEqual(before)

    await expect(spaces().setPublishes(1, true)).resolves.toBe(true)
    expect((await access()).toSorted()).toEqual([['draft', 'private', null, false], ['legacy', 'private', null, true], ['locked', 'private', null, true], ['trashed', 'private', null, true]])
  })

  it('is false for a space that does not exist', async () => {
    await expect(spaces().publishes(404)).resolves.toBe(false)
    await expect(spaces().setPublishes(404, true)).resolves.toBe(false)
  })
})

describe('a single space (sqlite)', () => {
  const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'sqlite')!)

  it('refuses a second one', async () => {
    await expect(db.instance.spaces.create({ slug: 'atelier', name: 'Atelier' })).rejects.toThrow(/holds a single space/)
  })
})

describe('the setting of an account in PostgreSQL', () => {
  let db: Awaited<ReturnType<typeof freshPglite>>

  beforeAll(async () => {
    db = await freshPglite()
    const { accounts, spaces } = postgresInstanceStores(db.db)
    await spaces.create({ slug: 'second', name: 'Second' })
    await accounts.upsertOnLogin({ id: 1, login: 'ann' })
    await accounts.upsertOnLogin({ id: 2, login: 'bob' })
    await db.inSpace(1).members.setRole(1, 'viewer')
    await db.inSpace(2).members.setRole(1, 'owner')
    await db.inSpace(2).members.setRole(2, 'editor')
  }, PGLITE_TIMEOUT)

  afterAll(() => db.close(), PGLITE_TIMEOUT)

  const memberships = (...settings: ReturnType<typeof asAccount>[]) => db.db.transaction(async (tx) => {
    for (const setting of settings)
      await tx.execute(setting)
    return (await tx.select().from(spaceMembers).orderBy(spaceMembers.spaceId)).map(row => [row.spaceId, row.userId, row.role])
  })

  it('opens the memberships of that account alone, in every space', async () => {
    await expect(memberships(asAccount(1))).resolves.toEqual([[1, 1, 'viewer'], [2, 1, 'owner']])
    await expect(memberships()).resolves.toEqual([])
  })

  it('opens nothing more in a transaction that sets a space too', async () => {
    await expect(memberships(asAccount(1), enterSpace(1))).resolves.toEqual([[1, 1, 'viewer']])
  })

  it('writes no membership', async () => {
    await db.db.transaction(async (tx) => {
      await tx.execute(asAccount(1))
      await tx.update(spaceMembers).set({ role: 'owner' })
      await tx.delete(spaceMembers)
    })
    await expect(memberships(asAccount(1))).resolves.toEqual([[1, 1, 'viewer'], [2, 1, 'owner']])
    await expect(db.db.transaction(async (tx) => {
      await tx.execute(asAccount(2))
      await tx.insert(spaceMembers).values({ spaceId: 1, userId: 2, role: 'owner' })
    })).rejects.toThrow()
  })

  it.each([0, -1, 1.5, Number.NaN, '1\', true) --'])('refuses the account %s', (id) => {
    expect(() => asAccount(id as number)).toThrow(/needs the id of an account/)
  })
})

describe('the suspension of a space', () => {
  const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)

  it('keeps its reason until the space opens again, and leaves the first space open', async () => {
    const { spaces } = db.instance
    const { id } = await spaces.create({ slug: 'atelier', name: 'Atelier' })
    await spaces.setSuspension(id, 'Hameçonnage')
    await expect(spaces.state(id)).resolves.toEqual({ suspension: 'Hameçonnage', closing: null, erased: false })
    await expect(spaces.bySlug('atelier')).resolves.toMatchObject({ suspension: 'Hameçonnage' })
    await spaces.setSuspension(id, null)
    await expect(spaces.state(id)).resolves.toEqual({ suspension: null, closing: null, erased: false })
    await expect(spaces.setSuspension(1, 'Hameçonnage')).rejects.toThrow('The first space')
  })
})

describe.each(ADAPTERS)('the limits of the first space ($name)', (adapter) => {
  const db = useAdapter(adapter)

  it('are none, and stay so', async () => {
    await expect(db.instance.spaces.setLimits(1, { deckLimit: 1 })).rejects.toThrow('The first space')
    await db.stores.mediaIndex.reserve('a.png', 60)
    await db.stores.mediaIndex.reserve('a.png', 60)
    await expect(db.rows.select('spaceMedia')).resolves.toMatchObject([{ mediaName: 'a.png', bytes: 60 }])
  })
})

describe.each(ADAPTERS)('the spaces of an account ($name)', (adapter) => {
  const db = useAdapter(adapter)

  it('are those it is a member of', async () => {
    await seedUser(db.rows, 1, 'ann', { role: 'editor' })
    await seedUser(db.rows, 2, 'bob', { role: 'anonymous' as 'viewer' })
    await expect(db.instance.accounts.spaces(1)).resolves.toEqual([{ id: 1, slug: 'default', name: 'Default', kind: 'team', role: 'editor', suspended: false, closingUntil: null, invited: false }])
    await expect(db.instance.accounts.spaces(2)).resolves.toEqual([])
    await expect(db.instance.accounts.spaces(404)).resolves.toEqual([])
  })
})

describe('the name of a space', () => {
  it.each(['a', '7', 'lucaspoulain', 'studio-lilas', 'vignette', 'a'.repeat(63)])('is a DNS label: %s', (name) => {
    expect(isSpaceName(name)).toBe(true)
  })

  it.each(['', '-a', 'a-', 'A', 'a.b', 'a_b', 'é', 'a b', 'xn--caf-dma', 'a'.repeat(64), 'atelier\n', 'slides', 'www', 'docs', 'csplab', 'support', 'mta-sts', 'vignettes', 'vignettes-support', 'mes-vignettes', 'default'])('is not %j', (name) => {
    expect(isSpaceName(name)).toBe(false)
  })
})
