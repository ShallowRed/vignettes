import { beforeEach, describe, expect, it, vi } from 'vitest'
import { assertCanCreateInProject, sharingLimitOn } from '../../layers/studio/server/utils/access'
import { getActor } from '../../layers/studio/server/utils/actor'
import { listVisiblePresentations, listVisibleProjects } from '../../layers/studio/server/utils/catalog'
import { useDraftStore, writeDraftText } from '../../layers/studio/server/utils/collab'
import { useDbContent, useDeckMeta, useGrants, usePermissionStore, useProjectPermissionStore, useProjectStore } from '../../layers/studio/server/utils/sources'
import { isPrivileged } from '../../layers/studio/shared/access'
import { ACCOUNT_ROLES } from '../../layers/studio/shared/access/roles'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

// The catalog reports capability, not role: an `editor` grant is what the server
// accepts for editing, so the payload must say so (the card's pencil follows it).
stubH3Globals()
setupServerDb()

const collab = () => asUser(10, 'collab')

beforeEach(async () => {
  // A published private deck plus an unpublished one, both in the same folder.
  await useDeckMeta().update('published-deck', { title: 'Publié', status: 'private', project: 'client' })
  await useDeckMeta().update('draft-deck', { title: 'Brouillon', status: 'private', project: 'client' })
  await testRows().update('decks', { publishedVersionId: 1 }, { slug: 'published-deck' })
  await seedAccount(10, 'collab', 'viewer')
})

describe('listVisiblePresentations', () => {
  it('reports canEdit for an editor grant on the deck', async () => {
    await usePermissionStore().set('published-deck', 10, 'editor', 'boss')
    const listed = await listVisiblePresentations(collab())
    expect(listed.find(d => d.slug === 'published-deck')?.canEdit).toBe(true)
  })

  it('reports canShare and the password state to the editor of the deck, and to nobody else', async () => {
    await usePermissionStore().set('published-deck', 10, 'editor', 'boss')
    await seedAccount(11, 'reader', 'viewer')
    await usePermissionStore().set('published-deck', 11, 'viewer', 'boss')
    const mine = (await listVisiblePresentations(collab())).find(d => d.slug === 'published-deck')
    expect(mine).toMatchObject({ canShare: true, hasPassword: false })
    const theirs = (await listVisiblePresentations(asUser(11, 'reader'))).find(d => d.slug === 'published-deck')
    expect(theirs?.canShare).toBeUndefined()
    expect(theirs?.hasPassword).toBeUndefined()
  })

  it('a folder editor grant opens every deck in it, unpublished ones included', async () => {
    await useProjectPermissionStore().set('client', 10, 'editor', 'boss')
    const listed = await listVisiblePresentations(collab())
    expect(listed.find(d => d.slug === 'published-deck')?.canEdit).toBe(true)
    expect(listed.find(d => d.slug === 'published-deck')?.published).toBe(true)
    expect(listed.find(d => d.slug === 'draft-deck')?.published).toBe(false)
  })

  it('a read-only grant sees published decks only, with no edit affordance', async () => {
    await useProjectPermissionStore().set('client', 10, 'viewer', 'boss')
    const listed = await listVisiblePresentations(collab())
    expect(listed.map(d => d.slug)).toEqual(['published-deck'])
    expect(listed[0]!.canEdit).toBeUndefined()
    expect(listed[0]!.published).toBeUndefined()
  })

  it('says nothing about editing to an anonymous visitor', async () => {
    const listed = await listVisiblePresentations(anon())
    expect(listed.every(d => d.canEdit === undefined)).toBe(true)
  })
})

describe('listVisibleProjects', () => {
  it('exposes the actor\'s own folder grant so the UI can key create on it', async () => {
    await useProjectPermissionStore().set('client', 10, 'editor', 'boss')
    const folders = await listVisibleProjects(collab())
    expect(folders.find(p => p.slug === 'client')?.myGrant).toBe('editor')
  })

  it('says of each folder whether the actor may create a deck in it, as the guard of the creation decides', async () => {
    await useProjectStore().create({ title: 'Client', slug: 'client' })
    for (const [index, role] of ACCOUNT_ROLES.entries()) {
      const id = 20 + index
      await seedAccount(id, role, role)
      for (const grant of ['editor', 'viewer', undefined] as const) {
        if (grant)
          await useProjectPermissionStore().set('client', id, grant, 'boss')
        else
          await useProjectPermissionStore().remove('client', id)
        const folder = (await listVisibleProjects(asUser(id, role))).find(p => p.slug === 'client')
        const allowed = await assertCanCreateInProject(asUser(id, role), 'client').then(() => true, () => false)
        expect(folder?.canCreateDeck ?? false, `${role}, ${grant ?? 'no'} grant`).toBe(allowed)
      }
    }
    const visitor = (await listVisibleProjects(anon())).find(p => p.slug === 'client')
    expect(visitor?.canCreateDeck ?? false).toBe(false)
  })
})

describe('unpublished changes', () => {
  const DECK = '---\ntitle: Live\nstatus: public\n---\n# v1\n'

  it('flags, for whoever may edit, a draft that differs from the published text', async () => {
    await seedAccount(3, 'ed', 'editor')
    await useDbContent().writer.save({ slug: 'live', raw: DECK, actor: 'unknown', accessFromText: true })
    await writeDraftText('live', DECK.replace('# v1', '# v2'))
    const listed = await listVisiblePresentations(asUser(3, 'ed'))
    expect(listed.find(d => d.slug === 'live')?.unpublishedChanges).toBe(true)
    // A visitor never learns about drafts.
    expect((await listVisiblePresentations(anon())).find(d => d.slug === 'live')?.unpublishedChanges).toBeUndefined()
  })

  it('stays quiet when the draft only repeats the published text', async () => {
    await seedAccount(3, 'ed', 'editor')
    await useDbContent().writer.save({ slug: 'live', raw: DECK, actor: 'unknown', accessFromText: true })
    await writeDraftText('live', DECK)
    const listed = await listVisiblePresentations(asUser(3, 'ed'))
    expect(listed.find(d => d.slug === 'live')?.unpublishedChanges).toBeUndefined()
  })
})

describe('the date and the flag of a published deck', () => {
  const DECK = '---\ntitle: Live\nstatus: public\n---\n# v1\n'
  const PAST = new Date('2026-01-01T00:00:00Z')
  const FUTURE = new Date(Date.now() + 3_600_000)
  const card = async (slug: string) => (await listVisiblePresentations(asUser(3, 'ed'))).find(d => d.slug === slug)

  beforeEach(async () => {
    await seedAccount(3, 'ed', 'editor')
    await useDbContent().writer.save({ slug: 'live', raw: DECK, actor: 'unknown', accessFromText: true })
  })

  it('keep the date of the version for a draft equal to it, saved later', async () => {
    await testRows().update('deckVersions', { publishedAt: PAST }, { deckSlug: 'live' })
    await testRows().update('decks', { updatedAt: PAST }, { slug: 'live' })
    await writeDraftText('live', DECK)
    expect(await card('live')).toMatchObject({ updatedAt: PAST.getTime() })
    expect((await card('live'))?.unpublishedChanges).toBeUndefined()
  })

  it('take the date of a draft that differs from the version', async () => {
    await testRows().update('deckVersions', { publishedAt: PAST }, { deckSlug: 'live' })
    await testRows().update('decks', { updatedAt: PAST }, { slug: 'live' })
    await writeDraftText('live', DECK.replace('# v1', '# v2'))
    expect(await card('live')).toMatchObject({ updatedAt: await useDraftStore().stamp('live'), unpublishedChanges: true })
  })

  it('flag a draft that differs from a version published after it', async () => {
    await writeDraftText('live', DECK.replace('# v1', '# v2'))
    await testRows().update('deckVersions', { publishedAt: FUTURE }, { deckSlug: 'live' })
    expect(await card('live')).toMatchObject({ unpublishedChanges: true })
  })
})

describe('the date of a deck never published', () => {
  const DRAFT = '---\ntitle: Brouillon\n---\n# Brouillon\n'

  it('is the last draft save, for whoever may edit the deck', async () => {
    await useProjectPermissionStore().set('client', 10, 'editor', 'boss')
    await writeDraftText('draft-deck', DRAFT)
    const stamp = await useDraftStore().stamp('draft-deck')
    const listed = await listVisiblePresentations(collab())
    expect(listed.find(d => d.slug === 'draft-deck')?.updatedAt).toBe(stamp)
  })
})

describe('the grants of a subfolder, read on its top-level folder', () => {
  const GRANTS = ['editor', 'viewer', undefined] as const
  const LIMIT = new Date(Math.floor(Date.now() / 1000 + 10 * 86_400) * 1000)
  const allowed = (promise: Promise<unknown>) => promise.then(() => true, () => false)

  beforeEach(async () => {
    await useProjectStore().create({ title: 'A', slug: 'a' })
    await useProjectStore().create({ title: 'B', parent: 'a', slug: 'b' })
    await useDeckMeta().update('in-root', { title: 'Racine', status: 'private', project: 'a' })
    await useDeckMeta().update('in-sub', { title: 'Sous-dossier', status: 'private', project: 'a/b' })
    await useDeckMeta().update('in-unknown', { title: 'Inconnu', status: 'private', project: 'a/x' })
    await testRows().update('decks', { publishedVersionId: 1 }, { slug: 'in-sub' })
    await testRows().update('decks', { publishedVersionId: 1 }, { slug: 'in-unknown' })
  })

  for (const [index, role] of ACCOUNT_ROLES.entries()) {
    for (const grant of GRANTS) {
      it(`gives a deck of a live subfolder the grant on the top-level folder, and a deck of an unknown subfolder none (${role}, ${grant ?? 'no'} grant)`, async () => {
        const id = 20 + index
        const event = () => asUser(id, role)
        await seedAccount(id, role, role)
        if (grant)
          await useProjectPermissionStore().set('a', id, grant, 'boss', grant === 'editor' ? LIMIT : null)

        expect(await useGrants().get('in-sub', id)).toBe(grant)
        expect(await useGrants().get('in-unknown', id)).toBeUndefined()
        const listed = await useGrants().listForUser(id)
        expect(listed.get('in-sub')).toBe(grant)
        expect(listed.has('in-unknown')).toBe(false)

        // Without an editor grant, the limit is the time of the call.
        vi.useFakeTimers({ toFake: ['Date'] })
        try {
          const actor = await getActor(event())
          expect(await sharingLimitOn(actor, 'in-sub')).toEqual(await sharingLimitOn(actor, 'in-root'))
          await useProjectPermissionStore().remove('a', id)
          const withoutGrant = await sharingLimitOn(actor, 'in-root')
          if (grant)
            await useProjectPermissionStore().set('a', id, grant, 'boss', grant === 'editor' ? LIMIT : null)
          expect(await sharingLimitOn(actor, 'in-unknown')).toEqual(withoutGrant)
        }
        finally {
          vi.useRealTimers()
        }

        expect(await allowed(assertCanCreateInProject(event(), 'a/b'))).toBe(await allowed(assertCanCreateInProject(event(), 'a')))
        expect(await allowed(assertCanCreateInProject(event(), 'a/x'))).toBe(await allowed(assertCanCreateInProject(event())))

        const folders = await listVisibleProjects(event())
        const subfolder = folders.find(p => p.slug === 'a/b')
        expect(subfolder?.canCreateDeck ?? false).toBe(await allowed(assertCanCreateInProject(event(), 'a/b')))
        if (!isPrivileged(role)) {
          expect(folders.map(p => p.slug).sort()).toEqual(grant ? ['a', 'a/b'] : [])
        }
      })
    }
  }

  it('lists the top-level folder and the subfolder of a deck an account lists, and no folder for a deck of an unknown subfolder', async () => {
    await usePermissionStore().set('in-unknown', 10, 'viewer', 'boss')
    expect((await listVisibleProjects(collab())).map(p => p.slug)).toEqual([])
    await usePermissionStore().set('in-sub', 10, 'viewer', 'boss')
    const folders = await listVisibleProjects(collab())
    expect(folders.map(p => p.slug).sort()).toEqual(['a', 'a/b'])
    expect(folders.every(p => p.canCreateDeck === false)).toBe(true)
  })

  it('lists a subfolder with its parent and without a share count to a privileged account', async () => {
    await seedAccount(1, 'boss', 'owner')
    const folders = await listVisibleProjects(asUser(1, 'boss'))
    expect(folders.find(p => p.slug === 'a')?.sharedCount).toBe(0)
    expect(folders.find(p => p.slug === 'a/b')).toMatchObject({ parent: 'a' })
    expect(folders.find(p => p.slug === 'a/b')?.sharedCount).toBeUndefined()
  })

  it('stops passing on the folder grant once the subfolder is in the trash', async () => {
    await useProjectPermissionStore().set('a', 10, 'editor', 'boss')
    await useProjectStore().softDelete('a/b')
    await useDeckMeta().restore('in-sub')
    expect(await useGrants().get('in-sub', 10)).toBeUndefined()
    expect((await useGrants().listForUser(10)).has('in-sub')).toBe(false)
  })
})
