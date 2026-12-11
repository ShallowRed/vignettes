import { beforeEach, describe, expect, it } from 'vitest'
import { useCollabServer } from '../../layers/studio/server/utils/collab'
import { useDeckMeta, useProjectPermissionStore, useProjectStore } from '../../layers/studio/server/utils/sources'
import { UNGROUPED_FOLDER_SLUG } from '../../layers/studio/shared/presentations/folder-view'
import { asUser, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

stubH3Globals()
setupServerDb()

const { default: createProject } = await import('../../layers/studio/server/api/admin/projects/index.post')
const { default: patchProject } = await import('../../layers/studio/server/api/admin/projects/[slug].patch')
const { default: trashProject } = await import('../../layers/studio/server/api/admin/projects/[slug].delete')
const { default: purgeProject } = await import('../../layers/studio/server/api/admin/trash/projects/[slug].delete')
const { default: restoreProject } = await import('../../layers/studio/server/api/admin/trash/projects/[slug]/restore.post')
const { default: listTrash } = await import('../../layers/studio/server/api/admin/trash/index.get')
const { default: createDeck } = await import('../../layers/studio/server/api/presentations.post')
const { default: patchDeck } = await import('../../layers/studio/server/api/admin/decks/[slug].patch')

const owner = (over: Record<string, unknown> = {}) => asUser(1, 'boss', over)

beforeEach(async () => {
  await seedAccount(1, 'boss', 'owner')
})

describe('the slug of the decks without a project', () => {
  it('refuses it as the chosen slug of a new folder (409)', async () => {
    await expect(createProject(owner({ body: { title: 'Divers', slug: UNGROUPED_FOLDER_SLUG } }))).rejects.toMatchObject({ statusCode: 409 })
  })

  it('refuses it as the new slug of a folder (409)', async () => {
    const { slug } = await useProjectStore().create({ title: 'Archives' })
    await expect(patchProject(owner({ params: { slug }, body: { slug: UNGROUPED_FOLDER_SLUG } }))).rejects.toMatchObject({ statusCode: 409 })
    expect(await useProjectStore().slugExists(slug)).toBe(true)
  })
})

describe('subfolders', () => {
  const store = useProjectStore
  // The router hands the path of a subfolder with its `/` encoded.
  const SUB = { slug: 'a%2Fb' }

  beforeEach(async () => {
    await store().create({ title: 'A', slug: 'a' })
    await store().create({ title: 'B', parent: 'a', slug: 'b' })
    await useDeckMeta().update('in-sub', { title: 'Deck', status: 'private', project: 'a/b' })
  })

  it('creates a subfolder under a live top-level folder, a segment the top level reserves included', async () => {
    expect(await createProject(owner({ body: { title: 'C', parent: 'a', slug: 'c' } }))).toMatchObject({ slug: 'a/c', parent: 'a' })
    expect(await createProject(owner({ body: { title: 'Divers', parent: 'a', slug: UNGROUPED_FOLDER_SLUG } }))).toMatchObject({ slug: `a/${UNGROUPED_FOLDER_SLUG}` })
    expect(await createProject(owner({ body: { title: 'B', parent: 'a' } }))).toMatchObject({ slug: 'a/b-2' })
  })

  it('refuses a parent that is unknown, trashed or a subfolder (400), and writes nothing', async () => {
    await store().create({ title: 'Gone', slug: 'gone' })
    await store().softDelete('gone')
    for (const parent of ['nowhere', 'gone', 'a/b'])
      await expect(createProject(owner({ body: { title: 'C', parent, slug: 'c' } }))).rejects.toMatchObject({ statusCode: 400 })
    expect(await store().children('gone')).toEqual([])
    expect(await store().slugExists('nowhere/c')).toBe(false)
    expect(await store().slugExists('a/b/c')).toBe(false)
  })

  it('refuses a path already taken under the parent (409)', async () => {
    await expect(createProject(owner({ body: { title: 'B', parent: 'a', slug: 'b' } }))).rejects.toMatchObject({ statusCode: 409 })
  })

  it('refuses to trash a folder or a subfolder while a collab session is open on a deck of the subtree (409)', async () => {
    const documents = useCollabServer().documents
    documents.set('in-sub', {} as any)
    try {
      await expect(trashProject(owner({ params: { slug: 'a' } }))).rejects.toMatchObject({ statusCode: 409 })
      await expect(trashProject(owner({ params: SUB }))).rejects.toMatchObject({ statusCode: 409 })
    }
    finally {
      documents.delete('in-sub')
    }
    expect(await store().isLive('a/b')).toBe(true)
  })

  it('trashes and purges a subfolder named by its encoded path', async () => {
    expect(await trashProject(owner({ params: SUB }))).toEqual({ ok: true })
    expect(await store().isLive('a/b')).toBe(false)
    expect(await store().isLive('a')).toBe(true)
    expect(await purgeProject(owner({ params: SUB }))).toEqual({ ok: true })
    expect(await store().slugExists('a/b')).toBe(false)
    expect(await useDeckMeta().existsIncludingTrashed('in-sub')).toBe(false)
  })

  it('refuses to purge a folder while a collab session is open on a trashed deck it erases (409), a deck restored on its own apart', async () => {
    const documents = useCollabServer().documents
    await trashProject(owner({ params: { slug: 'a' } }))
    documents.set('in-sub', {} as any)
    try {
      await expect(purgeProject(owner({ params: { slug: 'a' } }))).rejects.toMatchObject({ statusCode: 409 })
      await useDeckMeta().restore('in-sub')
      expect(await purgeProject(owner({ params: { slug: 'a' } }))).toEqual({ ok: true })
    }
    finally {
      documents.delete('in-sub')
    }
    expect(await useDeckMeta().isTrashed('in-sub')).toBe(false)
  })

  it('refuses to restore a subfolder whose folder is in the trash (409), and changes nothing', async () => {
    await trashProject(owner({ params: { slug: 'a' } }))
    await expect(restoreProject(owner({ params: SUB }))).rejects.toMatchObject({ statusCode: 409 })
    expect(await store().isLive('a/b')).toBe(false)
    expect(await useDeckMeta().isTrashed('in-sub')).toBe(true)
    expect(await restoreProject(owner({ params: { slug: 'a' } }))).toEqual({ ok: true })
    expect(await store().isLive('a/b')).toBe(true)
  })

  it('lists a trashed subfolder and its decks under its trashed folder', async () => {
    await useDeckMeta().update('in-a', { title: 'Deck A', status: 'private', project: 'a' })
    await trashProject(owner({ params: { slug: 'a' } }))
    expect(await listTrash(owner())).toEqual({
      projects: [{ slug: 'a', title: 'A', color: null, deckCount: 2, subfolders: [{ slug: 'a/b', title: 'B', deckCount: 1 }] }],
      decks: [],
    })
  })

  it('lists a deck filed under a subfolder path without a row under its trashed folder', async () => {
    await useDeckMeta().update('in-a', { title: 'Deck A', status: 'private', project: 'a/x' })
    await trashProject(owner({ params: { slug: 'a' } }))
    expect(await listTrash(owner())).toEqual({
      projects: [{ slug: 'a', title: 'A', color: null, deckCount: 2, subfolders: [{ slug: 'a/b', title: 'B', deckCount: 1 }] }],
      decks: [],
    })
  })

  it('lists a trashed subfolder of a live folder on its own', async () => {
    await trashProject(owner({ params: SUB }))
    expect((await listTrash(owner())).projects).toEqual([{ slug: 'a/b', title: 'B', color: null, deckCount: 1 }])
  })

  it('renames a subfolder under its parent, and refuses another parent (400)', async () => {
    await expect(patchProject(owner({ params: SUB, body: { slug: 'c/b' } }))).rejects.toMatchObject({ statusCode: 400 })
    await expect(patchProject(owner({ params: SUB, body: { slug: 'b' } }))).rejects.toMatchObject({ statusCode: 400 })
    await expect(patchProject(owner({ params: { slug: 'a' }, body: { slug: 'a/a' } }))).rejects.toMatchObject({ statusCode: 400 })
    expect(await patchProject(owner({ params: SUB, body: { slug: 'a/d' } }))).toMatchObject({ slug: 'a/d', parent: 'a' })
    expect(await useDeckMeta().projectOf('in-sub')).toBe('a/d')
  })

  it('refuses to rename a folder when a path of its renamed subfolders is taken (409), and writes nothing', async () => {
    await store().create({ title: 'C', slug: 'c' })
    await store().create({ title: 'B', parent: 'c', slug: 'b' })
    await useProjectPermissionStore().set('a', 1, 'editor', 'boss')
    await expect(patchProject(owner({ params: { slug: 'a' }, body: { slug: 'c' } }))).rejects.toMatchObject({ statusCode: 409 })
    await store().purge('c')
    // A subfolder row whose folder row is missing, written straight to the table.
    await testRows().insert('projects', { slug: 'e/b', title: 'B', createdAt: new Date(), updatedAt: new Date() })
    await expect(patchProject(owner({ params: { slug: 'a' }, body: { slug: 'e' } }))).rejects.toMatchObject({ statusCode: 409 })
    expect(await store().children('a')).toEqual(['a/b'])
    expect(await useDeckMeta().projectOf('in-sub')).toBe('a/b')
    expect(await useProjectPermissionStore().get('a', 1)).toBe('editor')
  })

  it('refuses a path that is not a folder path (400)', async () => {
    for (const slug of ['a%2Fb%2Fc', 'a%2F', '%2Fa'])
      await expect(trashProject(owner({ params: { slug } }))).rejects.toMatchObject({ statusCode: 400 })
  })

  it('refuses to create or move a deck to a path that names no live folder (400 No folder)', async () => {
    await store().softDelete('a/b')
    for (const project of ['a/x', 'a/b', 'a/b/c']) {
      await expect(createDeck(owner({ body: { slug: 'new-deck', title: 'New', project } }))).rejects.toMatchObject({ statusCode: 400, statusMessage: `No folder "${project}"` })
    }
    await useDeckMeta().update('in-a', { title: 'Deck A', status: 'private', project: 'a' })
    await expect(patchDeck(owner({ params: { slug: 'in-a' }, body: { project: 'a/x' } }))).rejects.toMatchObject({ statusCode: 400, statusMessage: 'No folder "a/x"' })
    await store().restore('a/b')
    expect(await patchDeck(owner({ params: { slug: 'in-a' }, body: { project: 'a/b' } }))).toBeTruthy()
    expect(await useDeckMeta().projectOf('in-a')).toBe('a/b')
  })
})
