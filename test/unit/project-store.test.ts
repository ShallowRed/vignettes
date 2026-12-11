import { describe, expect, it } from 'vitest'
import { ParentFolderNotLiveError } from '../../layers/studio/server/db/ports'
import { ADAPTERS, NOW, seedUser, useAdapter } from './helpers/adapters'

describe.each(ADAPTERS)('project store, lifecycle and trash ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const store = () => db.stores.projects
  const meta = () => db.stores.deckMeta
  const directory = () => ({ decks: db.stores.deckDirectory, projects: db.stores.projectDirectory })

  async function addDeck(slug: string, project?: string) {
    await db.rows.insert('decks', { slug, alias: slug, title: slug, managed: true, project: project ?? null, createdAt: NOW, updatedAt: NOW })
  }

  it('create derives a unique slug from the title', async () => {
    const a = await store().create({ title: 'Mon Dossier' })
    const b = await store().create({ title: 'Mon Dossier' })
    expect(a.slug).toBe('mon-dossier')
    expect(b.slug).toBe('mon-dossier-2')
  })

  it('create gives a folder titled « Divers » the next slug, the slug of the decks without a project being reserved', async () => {
    expect((await store().create({ title: 'Divers' })).slug).toBe('divers-2')
  })

  it('isLive accepts a live folder only', async () => {
    const project = await store().create({ title: 'Dossier' })
    expect(await store().isLive(project.slug)).toBe(true)
    expect(await store().isLive('mutualisation')).toBe(false)
    await store().softDelete(project.slug)
    expect(await store().isLive(project.slug)).toBe(false)
  })

  it('rename cascades the slug to decks and grants', async () => {
    const p = await store().create({ title: 'Client' })
    await addDeck('deck-a', p.slug)
    await seedUser(db.rows, 7, 'ana')
    await db.rows.insert('projectPermissions', { projectSlug: p.slug, userId: 7, role: 'viewer', grantedBy: 'ana', createdAt: NOW })

    expect(await store().slugExists(p.slug)).toBe(true)
    const renamed = await store().rename(p.slug, 'client-final')
    expect(renamed?.slug).toBe('client-final')

    expect(await db.rows.select('projects', { slug: p.slug })).toEqual([])
    expect((await db.rows.select('decks', { slug: 'deck-a' }))[0]?.project).toBe('client-final')
    expect(await db.rows.select('projectPermissions', { projectSlug: 'client-final' })).toHaveLength(1)
    expect(await db.rows.select('projectPermissions', { projectSlug: p.slug })).toHaveLength(0)
  })

  it('soft-deleting a project cascades to its live decks and hides them', async () => {
    const p = await store().create({ title: 'Client' })
    await addDeck('deck-a', p.slug)
    await addDeck('deck-b', p.slug)
    await addDeck('other', 'ailleurs')

    expect(await store().softDelete(p.slug)).toBe(true)

    // Project and its decks vanish from every read path.
    expect((await directory().projects.list()).map(x => x.slug)).not.toContain(p.slug)
    expect(await directory().projects.resolve(p.slug)).toBeNull()
    const listed = (await meta().listManaged()).map(d => d.slug)
    expect(listed).not.toContain('deck-a')
    expect(listed).not.toContain('deck-b')
    expect(listed).toContain('other') // a deck in another project is untouched
    expect(await directory().decks.resolveAlias('deck-a')).toBeNull()

    // They surface in the trash instead.
    expect((await store().listTrashed()).map(t => t.slug)).toEqual([p.slug])
    expect((await meta().listTrashed()).map(d => d.slug).sort()).toEqual(['deck-a', 'deck-b'])
  })

  it('restoring a project brings back the folder and all its decks', async () => {
    const p = await store().create({ title: 'Client' })
    await addDeck('deck-a', p.slug)
    await store().softDelete(p.slug)

    expect(await store().restore(p.slug)).toBe(true)
    expect((await directory().projects.list()).map(x => x.slug)).toContain(p.slug)
    expect((await meta().listManaged()).map(d => d.slug)).toContain('deck-a')
    expect(await store().listTrashed()).toEqual([])
  })

  it('purging a project permanently removes it and its decks', async () => {
    const p = await store().create({ title: 'Client' })
    await addDeck('deck-a', p.slug)
    await store().softDelete(p.slug)

    expect(await store().purge(p.slug)).toBe(true)
    expect(await db.rows.select('projects', { slug: p.slug })).toEqual([])
    expect(await db.rows.select('decks', { slug: 'deck-a' })).toEqual([])
  })

  it('lists the decks filed in a project, the live ones apart', async () => {
    const p = await store().create({ title: 'Client' })
    await addDeck('deck-a', p.slug)
    await addDeck('deck-b', p.slug)
    await addDeck('other', 'ailleurs')
    await meta().softDelete('deck-b')
    expect(await store().liveDeckSlugs(p.slug)).toEqual(['deck-a'])
    expect((await store().deckSlugs(p.slug)).sort()).toEqual(['deck-a', 'deck-b'])
  })

  describe('subfolders', () => {
    async function tree() {
      const a = await store().create({ title: 'A' })
      const b = await store().create({ title: 'B', parent: a.slug })
      await addDeck('in-a', a.slug)
      await addDeck('in-b', b.slug)
      return { a: a.slug, b: b.slug }
    }

    it('create files a subfolder under its parent, its segment derived from the title among its siblings', async () => {
      const a = await store().create({ title: 'A' })
      const first = await store().create({ title: 'Lot', parent: a.slug })
      const second = await store().create({ title: 'Lot', parent: a.slug })
      expect(first).toMatchObject({ slug: 'a/lot', parent: 'a' })
      expect(second.slug).toBe('a/lot-2')
      expect((await store().create({ title: 'Lot' })).slug).toBe('lot')
      expect((await directory().projects.resolve('a/lot'))?.parent).toBe('a')
      expect((await directory().projects.resolve('a'))?.parent).toBeUndefined()
    })

    it('create takes « divers » as a subfolder segment, the slug being reserved at the top level only', async () => {
      const a = await store().create({ title: 'A' })
      expect((await store().create({ title: 'Divers', parent: a.slug })).slug).toBe('a/divers')
    })

    it('two creations of one title under one parent at once get two paths', async () => {
      const a = await store().create({ title: 'A' })
      const made = await Promise.all([store().create({ title: 'Lot', parent: a.slug }), store().create({ title: 'Lot', parent: a.slug })])
      expect(made.map(p => p.slug).sort()).toEqual(['a/lot', 'a/lot-2'])
    })

    it('lists the subfolders of a folder by its path, a slug with _ apart', async () => {
      const { a, b } = await tree()
      const underscored = await store().create({ title: 'Voisin', slug: 'a_x' })
      const inUnderscored = await store().create({ title: 'C', parent: underscored.slug })
      // `LIKE 'a_x/%'` would also take `abx/c`: `_` matches any character.
      const lookalike = await store().create({ title: 'D', slug: 'abx' })
      await store().create({ title: 'C', parent: lookalike.slug })
      expect(await store().children(underscored.slug)).toEqual([inUnderscored.slug])
      expect(await store().children(a)).toEqual([b])
      expect(await store().children(b)).toEqual([])
      expect((await store().deckSlugs(a)).sort()).toEqual(['in-a', 'in-b'])
      expect(await store().liveDeckSlugs(b)).toEqual(['in-b'])
    })

    it('softDelete of a folder trashes its live subfolders and every live deck of its subtree, and nothing else', async () => {
      const { a, b } = await tree()
      const other = await store().create({ title: 'Autre' })
      await addDeck('elsewhere', other.slug)
      await addDeck('a-x', 'a_x')

      expect(await store().softDelete(a)).toBe(true)

      expect(await store().isLive(a)).toBe(false)
      expect(await store().isLive(b)).toBe(false)
      expect((await meta().listTrashed()).map(d => d.slug).sort()).toEqual(['in-a', 'in-b'])
      expect((await meta().listManaged()).map(d => d.slug).sort()).toEqual(['a-x', 'elsewhere'])
      expect(await store().isLive(other.slug)).toBe(true)
    })

    it('softDelete of a subfolder trashes it and its decks, its parent staying live', async () => {
      const { a, b } = await tree()
      expect(await store().softDelete(b)).toBe(true)
      expect(await store().isLive(a)).toBe(true)
      expect(await store().isLive(b)).toBe(false)
      expect((await meta().listTrashed()).map(d => d.slug)).toEqual(['in-b'])
    })

    it('restore of a folder brings back its whole subtree, a subfolder trashed before it included', async () => {
      const { a, b } = await tree()
      await store().softDelete(b)
      await store().softDelete(a)

      expect(await store().restore(a)).toBe(true)

      expect(await store().isLive(a)).toBe(true)
      expect(await store().isLive(b)).toBe(true)
      expect((await meta().listManaged()).map(d => d.slug).sort()).toEqual(['in-a', 'in-b'])
      expect(await store().listTrashed()).toEqual([])
    })

    it('create and restore refuse a parent that is trashed or unknown, and write nothing', async () => {
      const { a, b } = await tree()
      await store().softDelete(b)
      await store().softDelete(a)
      await expect(store().create({ title: 'C', parent: a })).rejects.toBeInstanceOf(ParentFolderNotLiveError)
      await expect(store().create({ title: 'C', parent: 'inconnu' })).rejects.toBeInstanceOf(ParentFolderNotLiveError)
      await expect(store().restore(b)).rejects.toBeInstanceOf(ParentFolderNotLiveError)
      expect(await store().slugExists(`${a}/c`)).toBe(false)
      expect(await store().isLive(b)).toBe(false)
    })

    it('purge of a folder removes its subfolders, their decks and the grants on it', async () => {
      const { a, b } = await tree()
      await seedUser(db.rows, 7, 'ana')
      await db.rows.insert('projectPermissions', { projectSlug: a, userId: 7, role: 'viewer', grantedBy: 'ana', createdAt: NOW })
      await addDeck('a-x', 'a_x')
      await store().softDelete(a)

      expect(await store().purge(a)).toBe(true)

      expect(await db.rows.select('projects', { slug: a })).toEqual([])
      expect(await db.rows.select('projects', { slug: b })).toEqual([])
      expect(await db.rows.select('decks', { slug: 'in-a' })).toEqual([])
      expect(await db.rows.select('decks', { slug: 'in-b' })).toEqual([])
      expect(await db.rows.select('projectPermissions', { projectSlug: a })).toEqual([])
      expect(await db.rows.select('decks', { slug: 'a-x' })).toHaveLength(1)
    })

    it('purge refuses a live folder, and moves a live deck of a purged subfolder to its folder', async () => {
      const { a, b } = await tree()
      expect(await store().purge(b)).toBe(false)
      expect(await store().purge(a)).toBe(false)
      expect(await store().isLive(b)).toBe(true)

      await store().softDelete(b)
      await meta().restore('in-b')
      expect(await store().purge(b)).toBe(true)

      expect(await db.rows.select('projects', { slug: b })).toEqual([])
      expect((await db.rows.select('decks', { slug: 'in-b' }))[0]).toMatchObject({ project: a, deletedAt: null })
    })

    it('purge of a folder moves a deck restored on its own out of any folder', async () => {
      const { a } = await tree()
      await store().softDelete(a)
      await meta().restore('in-b')
      expect(await store().purge(a)).toBe(true)

      expect((await db.rows.select('decks', { slug: 'in-b' }))[0]).toMatchObject({ project: null, deletedAt: null })
      expect(await db.rows.select('decks', { slug: 'in-a' })).toEqual([])
    })

    it('rename of a folder rewrites its subfolders, a trashed one included, their decks and its grants', async () => {
      const { a, b } = await tree()
      const trashed = await store().create({ title: 'Vieux', parent: a })
      await addDeck('in-old', trashed.slug)
      await store().softDelete(trashed.slug)
      await seedUser(db.rows, 7, 'ana')
      await db.rows.insert('projectPermissions', { projectSlug: a, userId: 7, role: 'viewer', grantedBy: 'ana', createdAt: NOW })

      expect(await store().rename(a, 'c')).toMatchObject({ slug: 'c' })

      expect((await store().children('c')).sort()).toEqual(['c/b', 'c/vieux'])
      expect((await db.rows.select('decks', { slug: 'in-a' }))[0]?.project).toBe('c')
      expect((await db.rows.select('decks', { slug: 'in-b' }))[0]?.project).toBe('c/b')
      expect((await db.rows.select('decks', { slug: 'in-old' }))[0]?.project).toBe('c/vieux')
      expect(await store().isLive('c/vieux')).toBe(false)
      expect(await db.rows.select('projectPermissions', { projectSlug: 'c' })).toHaveLength(1)
      for (const old of [a, b, trashed.slug]) {
        expect(await db.rows.select('projects', { slug: old })).toEqual([])
        expect(await db.rows.select('decks', { project: old })).toEqual([])
      }
      expect(await db.rows.select('projectPermissions', { projectSlug: a })).toEqual([])
    })

    it('rename of a subfolder rewrites it and its decks', async () => {
      const { a, b } = await tree()
      expect(await store().rename(b, 'a/d')).toMatchObject({ slug: 'a/d', parent: 'a' })
      expect(await store().children(a)).toEqual(['a/d'])
      expect((await db.rows.select('decks', { slug: 'in-b' }))[0]?.project).toBe('a/d')
      expect((await db.rows.select('decks', { slug: 'in-a' }))[0]?.project).toBe('a')
    })

    it('takes a deck filed under a subfolder path without a row along with its folder', async () => {
      const { a } = await tree()
      await addDeck('in-stray', `${a}/x`)
      expect(await store().liveDeckSlugs(a)).toEqual(['in-a', 'in-b', 'in-stray'])

      await store().softDelete(a)
      expect((await db.rows.select('decks', { slug: 'in-stray' }))[0]?.deletedAt).not.toBeNull()
      await store().restore(a)
      expect((await db.rows.select('decks', { slug: 'in-stray' }))[0]?.deletedAt).toBeNull()

      await store().rename(a, 'c')
      expect((await db.rows.select('decks', { slug: 'in-stray' }))[0]?.project).toBe('c/x')
      expect(await db.rows.select('decks', { project: `${a}/x` })).toEqual([])

      await store().softDelete('c')
      expect(await store().purge('c')).toBe(true)
      expect(await db.rows.select('decks', { slug: 'in-stray' })).toEqual([])
    })

    it('leaves a deck filed by a top-level slug in its folder', async () => {
      const { a } = await tree()
      expect(await store().liveDeckSlugs(a)).toContain('in-a')
      expect((await db.rows.select('decks', { slug: 'in-a' }))[0]?.project).toBe('a')
    })
  })
})
