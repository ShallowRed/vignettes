import { beforeEach, describe, expect, it } from 'vitest'
import { PublishedVersionChangedError } from '../../layers/studio/server/db/ports'
import { ADAPTERS, useAdapter } from './helpers/adapters'

const DECK = `---
title: Mon deck
status: public
theme: minimal
project: interne
---

# Contenu
`

describe.each(ADAPTERS)('deck content ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const content = () => db.stores.content
  const deck = async (slug: string) => (await db.rows.select('decks', { slug }))[0]!

  it('misses on an unpublished deck', async () => {
    expect(await content().source.load('nope')).toBeNull()
  })

  it('publishes then serves the exact markdown', async () => {
    await content().writer.save({ slug: 'my-deck', raw: DECK, actor: 'unknown', accessFromText: true })
    expect((await content().source.load('my-deck'))?.raw).toBe(DECK)
  })

  it('derives the catalog and access axes from the frontmatter', async () => {
    await content().writer.save({ slug: 'my-deck', raw: DECK, actor: 'unknown', accessFromText: true })
    const row = await deck('my-deck')
    expect(row.title).toBe('Mon deck')
    expect(row.status).toBe('public')
    expect(row.theme).toBe('minimal')
    expect(row.project).toBe('interne')
    expect(row.managed).toBe(true)
  })

  it('defaults the status closed when the frontmatter has none', async () => {
    await content().writer.save({ slug: 'bare', raw: '# Sans frontmatter', actor: 'unknown', accessFromText: true })
    expect((await deck('bare')).status).toBe('private')
  })

  it('keeps every published version immutable and serves the latest', async () => {
    await content().writer.save({ slug: 'd', raw: '# v1', actor: { id: 1, login: 'a' }, accessFromText: true })
    await content().writer.save({ slug: 'd', raw: '# v2', actor: { id: 2, login: 'b' }, accessFromText: true })
    expect((await content().source.load('d'))?.raw).toBe('# v2')
    const versions = await db.rows.select('deckVersions', { deckSlug: 'd' })
    expect(versions.map(v => v.raw)).toEqual(['# v1', '# v2'])
    expect(versions.map(v => v.publishedBy)).toEqual(['a', 'b'])
  })

  it('writes over the published version it expects, and refuses another without writing', async () => {
    await expect(content().writer.save({ slug: 'd', raw: '# v1', actor: { id: 1, login: 'a' }, accessFromText: true, expectedPublishedVersion: null })).resolves.toBeDefined()
    const first = await content().publishedVersion('d')
    await content().writer.save({ slug: 'd', raw: '# v2', actor: { id: 2, login: 'b' }, accessFromText: true, expectedPublishedVersion: first })
    await expect(content().writer.save({ slug: 'd', raw: '# v3', actor: { id: 3, login: 'c' }, accessFromText: true, expectedPublishedVersion: first }))
      .rejects
      .toBeInstanceOf(PublishedVersionChangedError)
    await expect(content().writer.save({ slug: 'new', raw: '# n', actor: { id: 3, login: 'c' }, accessFromText: true, expectedPublishedVersion: first }))
      .rejects
      .toBeInstanceOf(PublishedVersionChangedError)
    expect((await content().source.load('d'))?.raw).toBe('# v2')
    expect(await content().source.load('new')).toBeNull()
  })

  it('does not serve a soft-deleted deck', async () => {
    await content().writer.save({ slug: 'trashed', raw: '# hidden', actor: 'unknown', accessFromText: true })
    await db.rows.update('decks', { deletedAt: new Date() }, { slug: 'trashed' })
    expect(await content().source.load('trashed')).toBeNull()
  })

  it('republishing cannot reopen a deck an admin closed', async () => {
    // The incident shape: published public, admin flips to private in the DB
    // (managed row = access truth), then a republish carries a stale
    // `status: public` frontmatter. The DB status must survive.
    await content().writer.save({ slug: 'client', raw: DECK, actor: 'unknown', accessFromText: true })
    await db.rows.update('decks', { status: 'private', managed: true }, { slug: 'client' })
    await content().writer.save({ slug: 'client', raw: DECK, actor: 'unknown', accessFromText: true })
    expect((await deck('client')).status).toBe('private')
  })

  it('the first publish still derives access axes from the frontmatter', async () => {
    // An unmanaged anchor row (draft-only deck) has no admin intent to protect.
    await db.rows.insert('decks', { slug: 'fresh', title: 'fresh', createdAt: new Date(), updatedAt: new Date() })
    await content().writer.save({ slug: 'fresh', raw: DECK, actor: 'unknown', accessFromText: true })
    expect((await deck('fresh')).status).toBe('public')
  })

  describe('a row that is not managed', () => {
    const ACCESS_TEXT = `---
title: Ouvert
status: public
accessPassword: hash-of-the-text
project: autre
---

# Contenu
`
    const LEGACY_TEXT = ACCESS_TEXT.replace('status: public', 'access: semi-private')
    const CLOSED_TEXT = `---
title: Fermé
status: private
project: autre
---

# Contenu
`
    const axes = async (slug: string) => {
      const row = await deck(slug)
      return { status: row.status, accessPasswordHash: row.accessPasswordHash, project: row.project, managed: row.managed }
    }
    // A published row that predates the `managed` flag, as the migration 0002 of SQLite leaves it.
    const publishedUnmanaged = async (slug: string, raw: string) => {
      await content().writer.save({ slug, raw, actor: 'unknown', accessFromText: true })
      await db.rows.update('decks', { managed: false, status: 'private', accessPasswordHash: null, project: 'equipe' }, { slug })
    }

    describe('published by an account that may set its access from the text', () => {
      it('takes the access axes of the text it publishes when it has no published version', async () => {
        await db.rows.insert('decks', { slug: 'fresh', title: 'fresh', project: 'equipe', createdAt: new Date(), updatedAt: new Date() })
        await content().writer.save({ slug: 'fresh', raw: ACCESS_TEXT, actor: 'unknown', accessFromText: true })
        expect(await axes('fresh')).toEqual({ status: 'public', accessPasswordHash: 'hash-of-the-text', project: 'autre', managed: true })
      })

      it('takes the access axes of the new text when it has a published version', async () => {
        await publishedUnmanaged('old', ACCESS_TEXT)
        await content().writer.save({ slug: 'old', raw: CLOSED_TEXT, actor: 'unknown', accessFromText: true })
        expect(await axes('old')).toEqual({ status: 'private', accessPasswordHash: null, project: 'autre', managed: true })
      })

      it('reads the earlier key access of the new text', async () => {
        await publishedUnmanaged('old', CLOSED_TEXT)
        await content().writer.save({ slug: 'old', raw: LEGACY_TEXT, actor: 'unknown', accessFromText: true })
        expect(await axes('old')).toEqual({ status: 'semi-private', accessPasswordHash: 'hash-of-the-text', project: 'autre', managed: true })
      })
    })

    describe('published by an account without a global role', () => {
      it('turns private in its own folder when it has no published version, whatever the text says', async () => {
        const texts = { fresh: ACCESS_TEXT, legacy: LEGACY_TEXT.replace('access: semi-private', 'access: public') }
        for (const [slug, raw] of Object.entries(texts)) {
          await db.rows.insert('decks', { slug, title: slug, project: 'equipe', createdAt: new Date(), updatedAt: new Date() })
          await content().writer.save({ slug, raw, actor: 'unknown', accessFromText: false })
          expect(await axes(slug)).toEqual({ status: 'private', accessPasswordHash: null, project: 'equipe', managed: true })
        }
      })

      it('keeps the status and the password of its published text, and its folder, when it has a published version', async () => {
        await publishedUnmanaged('old', ACCESS_TEXT)
        await content().writer.save({ slug: 'old', raw: CLOSED_TEXT, actor: 'unknown', accessFromText: false })
        expect(await axes('old')).toEqual({ status: 'public', accessPasswordHash: 'hash-of-the-text', project: 'equipe', managed: true })
      })

      it('reads the earlier key access of its published text', async () => {
        await publishedUnmanaged('old', LEGACY_TEXT)
        await content().writer.save({ slug: 'old', raw: ACCESS_TEXT, actor: 'unknown', accessFromText: false })
        expect(await axes('old')).toEqual({ status: 'semi-private', accessPasswordHash: 'hash-of-the-text', project: 'equipe', managed: true })
      })

      it('turns private without a folder when it has no row', async () => {
        await content().writer.save({ slug: 'new', raw: ACCESS_TEXT, actor: 'unknown', accessFromText: false })
        expect(await axes('new')).toEqual({ status: 'private', accessPasswordHash: null, project: null, managed: true })
      })
    })
  })

  describe('in a space that does not publish', () => {
    beforeEach(() => db.instance.spaces.setPublishes(1, false))
    const OPEN_TEXT = DECK.replace('status: public', 'status: semi-private\naccessPassword: hash-of-the-text')
    const access = async (slug: string) => {
      const row = await deck(slug)
      return { status: row.status, accessPasswordHash: row.accessPasswordHash, project: row.project }
    }

    it('keeps private a new deck, in the folder of its text, and a deck that a row had opened', async () => {
      await content().writer.save({ slug: 'new', raw: OPEN_TEXT, actor: 'unknown', accessFromText: true })
      await expect(access('new')).resolves.toEqual({ status: 'private', accessPasswordHash: null, project: 'interne' })

      await db.rows.update('decks', { status: 'public', accessPasswordHash: 'hash', project: 'equipe' }, { slug: 'new' })
      await content().writer.save({ slug: 'new', raw: OPEN_TEXT, actor: 'unknown', accessFromText: true })
      await expect(access('new')).resolves.toEqual({ status: 'private', accessPasswordHash: null, project: 'equipe' })
    })
  })

  it('content axes keep following the frontmatter on republish', async () => {
    await content().writer.save({ slug: 'my-deck', raw: DECK, actor: 'unknown', accessFromText: true })
    const renamed = DECK.replace('title: Mon deck', 'title: Renommé').replace('theme: minimal', 'theme: dsfr')
    await content().writer.save({ slug: 'my-deck', raw: renamed, actor: 'unknown', accessFromText: true })
    const row = await deck('my-deck')
    expect(row.title).toBe('Renommé')
    expect(row.theme).toBe('dsfr')
  })

  it('a folder move or rename survives a republish with stale frontmatter', async () => {
    // The project decides which master keys apply: once managed, the DB value
    // wins over the source's stale `project:` (a folder rename cascades in DB
    // only — every deck's frontmatter would otherwise undo it at republish).
    await content().writer.save({ slug: 'my-deck', raw: DECK, actor: 'unknown', accessFromText: true })
    await db.rows.update('decks', { project: 'renomme' }, { slug: 'my-deck' })
    await content().writer.save({ slug: 'my-deck', raw: DECK, actor: 'unknown', accessFromText: true })
    expect((await deck('my-deck')).project).toBe('renomme')
  })
})
