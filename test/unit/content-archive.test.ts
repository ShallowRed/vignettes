import { describe, expect, it } from 'vitest'
import { PublishedVersionChangedError } from '../../layers/studio/server/db/ports'
import { ADAPTERS, NOW, seedDeck, useAdapter } from './helpers/adapters'

const AT = new Date(1_700_000_100_000)

describe.each(ADAPTERS)('content archive ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const archive = () => db.stores.archive

  it('reads every deck by slug, trashed ones included, with its served markdown', async () => {
    await seedDeck(db.rows, 'zeta', { managed: true, deletedAt: NOW })
    await seedDeck(db.rows, 'alpha', { alias: 'a', family: 'f' })
    await db.stores.content.writer.save({ slug: 'alpha', raw: '# alpha', actor: 'unknown', accessFromText: true })
    expect(await archive().decks()).toMatchObject([
      { slug: 'alpha', alias: 'a', family: 'f', managed: true, trashed: false, raw: '# alpha' },
      { slug: 'zeta', managed: true, trashed: true, raw: null },
    ])
  })

  it('reads the projects by order then slug, and the historical aliases by alias', async () => {
    await db.rows.insert('projects', [
      { slug: 'b', title: 'B', order: 1, createdAt: NOW, updatedAt: NOW, deletedAt: NOW },
      { slug: 'a', title: 'A', order: 1, color: '#fff', createdAt: NOW, updatedAt: NOW },
      { slug: 'c', title: 'C', order: 0, createdAt: NOW, updatedAt: NOW },
    ])
    await seedDeck(db.rows, 'd')
    await db.rows.insert('deckAliases', [{ alias: 'z/old', deckSlug: 'd' }, { alias: 'a/old', deckSlug: 'd' }])
    expect(await archive().projects()).toEqual([
      { slug: 'c', title: 'C', order: 0, color: null, trashed: false },
      { slug: 'a', title: 'A', order: 1, color: '#fff', trashed: false },
      { slug: 'b', title: 'B', order: 1, color: null, trashed: true },
    ])
    expect(await archive().aliases()).toEqual([{ alias: 'a/old', slug: 'd' }, { alias: 'z/old', slug: 'd' }])
  })

  it('applies projects, decks, versions and aliases in order, signed and dated', async () => {
    await db.rows.insert('projects', { slug: 'p', title: 'Old', order: 3, icon: 'star', createdAt: NOW, updatedAt: NOW })
    await archive().apply([
      { kind: 'project', project: { slug: 'p', title: 'P', order: 1, color: '#000' } },
      { kind: 'project', project: { slug: 'q', title: 'Q', order: 2, color: null } },
      { kind: 'deck', slug: 'd', axes: { title: 'D', status: 'public', project: 'p' } },
      { kind: 'version', slug: 'd', raw: '# d' },
      { kind: 'alias', alias: 'old/d', slug: 'd' },
      { kind: 'alias', alias: 'old/d', slug: 'd' },
    ], { by: 'content-import', at: AT })

    expect(await db.rows.select('projects', { slug: 'p' })).toMatchObject([{ title: 'P', order: 1, color: '#000', icon: 'star', createdAt: NOW, updatedAt: AT }])
    expect(await db.rows.select('projects', { slug: 'q' })).toMatchObject([{ title: 'Q', createdAt: AT }])
    const [deck] = await db.rows.select('decks', { slug: 'd' })
    expect(deck).toMatchObject({ title: 'D', status: 'public', project: 'p', managed: true, createdAt: AT, updatedAt: AT })
    const [version] = await db.rows.select('deckVersions', { deckSlug: 'd' })
    expect(version).toMatchObject({ raw: '# d', publishedBy: 'content-import', publishedAt: AT })
    expect(deck!.publishedVersionId).toBe(version!.id)
    expect(await archive().aliases()).toEqual([{ alias: 'old/d', slug: 'd' }])
  })

  it('records the images a version cites in the media index', async () => {
    await archive().apply([
      { kind: 'deck', slug: 'd', axes: {} },
      { kind: 'version', slug: 'd', raw: '![](/images/team/a.png)\n\n![](/media/0123456789abcdef0123456789abcdef.png)' },
    ], { by: 'content-import', at: AT })
    expect(await db.stores.mediaIndex.decksFor('images/team/a.png')).toEqual(['d'])
    expect(await db.stores.mediaIndex.decksFor('0123456789abcdef0123456789abcdef.png')).toEqual(['d'])
  })

  it('updates only the given columns of a deck, titled by its slug when created without one', async () => {
    await seedDeck(db.rows, 'kept', { title: 'Kept', theme: 'dsfr', status: 'private' })
    await archive().apply([
      { kind: 'deck', slug: 'kept', axes: { theme: 'minimal' } },
      { kind: 'deck', slug: 'bare', axes: {} },
    ], { by: 'content-pull', at: AT })
    expect(await db.rows.select('decks', { slug: 'kept' })).toMatchObject([{ title: 'Kept', theme: 'minimal', status: 'private', managed: true }])
    expect(await db.rows.select('decks', { slug: 'bare' })).toMatchObject([{ title: 'bare', status: 'private', managed: true }])
  })

  it('writes nothing when one write fails', async () => {
    await expect(archive().apply([
      { kind: 'deck', slug: 'd', axes: { title: 'D' } },
      { kind: 'version', slug: 'ghost', raw: '# orphan' },
    ], { by: 'content-import', at: AT })).rejects.toThrow()
    expect(await db.rows.select('decks', { slug: 'd' })).toEqual([])
  })

  it('reads back the subfolders and the folder of each deck it applies', async () => {
    await archive().apply([
      { kind: 'project', project: { slug: 'a', title: 'A', order: 0, color: null } },
      { kind: 'project', project: { slug: 'a/b', title: 'B', order: 1, color: null } },
      { kind: 'deck', slug: 'in-a', axes: { project: 'a' } },
      { kind: 'deck', slug: 'in-b', axes: { project: 'a/b' } },
    ], { by: 'content-import', at: AT })

    expect(await archive().projects()).toEqual([
      { slug: 'a', title: 'A', order: 0, color: null, trashed: false },
      { slug: 'a/b', title: 'B', order: 1, color: null, trashed: false },
    ])
    expect((await archive().decks()).map(d => [d.slug, d.project])).toEqual([['in-a', 'a'], ['in-b', 'a/b']])
    expect(await db.stores.projectDirectory.resolve('a/b')).toMatchObject({ slug: 'a/b', parent: 'a' })
  })
})

describe.each(ADAPTERS)('a version that replaces another ($name)', (adapter) => {
  const db = useAdapter(adapter)

  it('is refused with every write once another version is served', async () => {
    const { archive } = db.stores
    const stamp = { by: 'unknown', at: NOW }
    await archive.apply([{ kind: 'deck', slug: 'a', axes: {} }, { kind: 'version', slug: 'a', raw: '# One', replaces: null }], stamp)
    const [{ publishedVersionId }] = await archive.decks() as [{ publishedVersionId: number }]
    await archive.apply([{ kind: 'version', slug: 'a', raw: '# Two', replaces: publishedVersionId }], stamp)
    await expect(archive.apply([{ kind: 'deck', slug: 'b', axes: {} }, { kind: 'version', slug: 'a', raw: '# Three', replaces: publishedVersionId }], stamp))
      .rejects
      .toThrow(PublishedVersionChangedError)
    expect((await archive.decks()).map(deck => [deck.slug, deck.raw])).toEqual([['a', '# Two']])
  })
})
