import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { copySqliteToPostgres } from '../../layers/studio/server/db/postgres/copy-from-sqlite'
import { postgresInstanceStores } from '../../layers/studio/server/db/postgres/index'
import * as pgSchema from '../../layers/studio/server/db/postgres/schema'
import { createSqliteInstanceStores, migrateSqlite, openSqlite, sqliteStoresInSpace } from '../../layers/studio/server/db/sqlite/index'
import * as sqliteSchema from '../../layers/studio/server/db/sqlite/schema'
import { markdownToYDocUpdate, yDocUpdateToMarkdown } from '../../layers/studio/shared/collab/ydoc'
import { freshPglite, freshSqlite, NOW, PGLITE_TIMEOUT, postgresRows, schemaTableNames, seedUser, sqliteRows } from './helpers/adapters'

const ALICE = { id: 101, login: 'alice' }

describe('copy of a SQLite database into PostgreSQL', () => {
  let target: Awaited<ReturnType<typeof freshPglite>>

  beforeAll(async () => {
    target = await freshPglite()
  }, PGLITE_TIMEOUT)

  afterAll(() => target.close(), PGLITE_TIMEOUT)

  it('copies every row, then numbers the next version after the ids the source gave', async () => {
    const source = freshSqlite()
    const from = sqliteStoresInSpace(source, 1)
    const fromInstance = createSqliteInstanceStores(source)
    await seedUser(sqliteRows(source), 101, 'alice', { role: 'editor' })
    await seedUser(sqliteRows(source), 202, 'bob')
    await fromInstance.accounts.remove(202)
    await fromInstance.spaces.rename(1, 'atelier-lilas')
    await fromInstance.spaces.setPublishes(1, false)
    source.update(sqliteSchema.spaces).set({ deckLimit: 5, textLimitBytes: 4 * 1024 ** 3, mediaLimitBytes: 3 * 1024 ** 3 }).run()
    await from.mediaIndex.reserve('a.png', 60)
    await from.projects.create({ title: 'Atelier' })
    await from.content.writer.save({ slug: 'deck', raw: '---\ntitle: Deck\nproject: atelier\n---\n\n# One', actor: ALICE, accessFromText: true })
    await from.drafts.create('deck', markdownToYDocUpdate('# Draft'))
    await from.snapshots.add('deck', { raw: '# Snapshot', authors: [ALICE], at: NOW })
    await from.deckGrants.set('deck', 101, 'editor', ALICE)
    const token = { name: 'CLI', scope: 'write' as const, prefix: 'vgt_00000000', expiresAt: NOW }
    await fromInstance.tokens.create(101, { ...token, tokenHash: 'hash-1' }, NOW)

    // A server that started on the target recorded its data migrations there.
    const rows = postgresRows(target.db)
    await rows.insert('dataMigrations', { name: 'index-existing-deck-media', appliedAt: NOW })
    const copied = await copySqliteToPostgres(source, target.db)

    expect(copied).toMatchObject({ users: 1, projects: 1, decks: 1, deck_versions: 1, deck_draft_snapshots: 1, deck_drafts: 1, deck_permissions: 1, personal_tokens: 1, space_media: 1, data_migrations: 0 })
    // A table of either schema left out of the copy fails here.
    expect(Object.keys(copied).sort()).toEqual(schemaTableNames(pgSchema))
    expect(Object.keys(copied).sort()).toEqual(schemaTableNames(sqliteSchema))
    expect(await rows.select('dataMigrations')).toEqual([])
    expect(await target.db.select().from(pgSchema.spaces)).toEqual(source.select().from(sqliteSchema.spaces).all())
    // The source keeps its times to the second.
    expect(await rows.select('spaceNames')).toEqual(source.select().from(sqliteSchema.spaceNames).orderBy(sqliteSchema.spaceNames.name).all())
    expect(await rows.select('spaceMembers')).toEqual([{ spaceId: 1, userId: 101, role: 'editor', invitedAs: null }])
    const to = target.inSpace(1)
    const toInstance = postgresInstanceStores(target.db)
    expect(await to.archive.decks()).toEqual(await from.archive.decks())
    expect(yDocUpdateToMarkdown((await to.drafts.load('deck'))!)).toBe('# Draft')
    expect(await to.snapshots.list('deck')).toEqual(await from.snapshots.list('deck'))
    expect(await rows.select('deckVersions')).toEqual([expect.objectContaining({ publishedBy: 'alice', publishedById: 101 })])
    expect(await rows.select('deckDraftSnapshots')).toEqual([expect.objectContaining({ authors: ['alice'], authorIds: [101] })])
    expect(await rows.select('deckPermissions')).toEqual([expect.objectContaining({ grantedBy: 'alice', grantedById: 101 })])
    expect(await to.deckGrants.listForDeck('deck')).toEqual(await from.deckGrants.listForDeck('deck'))
    await to.content.writer.save({ slug: 'deck', raw: '# Two', actor: 'unknown', accessFromText: true })
    expect((await to.versionHistory.list('deck')).map(version => version.id)).toEqual([2, 1])
    await expect(toInstance.accounts.upsertOAuthLogin({ provider: 'google', providerId: 'sub-carol', login: 'carol@example.com' })).resolves.toMatchObject({ id: expect.any(Number) })
    expect(await toInstance.tokens.listForUser(101)).toEqual(await fromInstance.tokens.listForUser(101))
    await expect(toInstance.tokens.create(101, { ...token, tokenHash: 'hash-2' }, NOW)).resolves.toMatchObject({ id: 2 })

    await expect(copySqliteToPostgres(source, target.db)).rejects.toThrow(/already holds rows/)
  })

  it('copies nothing when a table of the target does not hold the rows of the source', async () => {
    const altered = await freshPglite()
    await altered.db.execute('create function crop() returns trigger language plpgsql as $$ begin new.ydoc := substring(new.ydoc from 1 for 4); return new; end $$')
    await altered.db.execute('create trigger crop before insert on deck_drafts for each row execute function crop()')
    const source = freshSqlite()
    await seedUser(sqliteRows(source), 101, 'alice', { role: 'editor' })
    await sqliteStoresInSpace(source, 1).drafts.create('deck', markdownToYDocUpdate('# Draft'))

    await expect(copySqliteToPostgres(source, altered.db)).rejects.toThrow(/deck_drafts/)
    await expect(postgresRows(altered.db).select('users')).resolves.toEqual([])
    await altered.close()
  }, PGLITE_TIMEOUT)

  it('copies nothing when another connection writes to the source during the copy', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'db-copy-'))
    const [source, server] = [openSqlite(join(dir, 'slides.db')), openSqlite(join(dir, 'slides.db'))]
    migrateSqlite(source)
    const empty = await freshPglite()

    const copy = copySqliteToPostgres(source, empty.db)
    await sqliteStoresInSpace(server, 1).drafts.create('deck', markdownToYDocUpdate('# Draft'))

    await expect(copy).rejects.toThrow(/changed during the copy/)
    await expect(postgresRows(empty.db).select('deckDrafts')).resolves.toEqual([])
    await empty.close()
    source.$client.close()
    server.$client.close()
    rmSync(dir, { recursive: true })
  }, PGLITE_TIMEOUT)

  it('refuses a target with a space that the source lacks, whose names it would erase', async () => {
    const other = await freshPglite()
    const { spaces } = postgresInstanceStores(other.db)
    await spaces.create({ slug: 'atelier', name: 'Atelier' })

    await expect(copySqliteToPostgres(freshSqlite(), other.db)).rejects.toThrow(/already holds rows in spaces/)
    await expect(spaces.bySlug('atelier')).resolves.toMatchObject({ id: 2 })
    await other.close()
  }, PGLITE_TIMEOUT)
})
