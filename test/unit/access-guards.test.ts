import process from 'node:process'
import { beforeEach, describe, expect, it } from 'vitest'
import { assertCanCreateInProject, assertCanEditDeck, assertCanShareDeck, assertOwner, assertPrivileged, assertSignedIn, gateDeckAccess, unlockDeck } from '../../layers/studio/server/utils/access'
import { accessCookieName, mintAccessPass } from '../../layers/studio/server/utils/access-pass'
import { getActor, getAppSession } from '../../layers/studio/server/utils/actor'
import { listVisiblePresentations, listVisibleProjects } from '../../layers/studio/server/utils/catalog'
import { hashAccessPassword } from '../../layers/studio/server/utils/password'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDeckMeta, usePermissionStore, useProjectPermissionStore, useProjectStore } from '../../layers/studio/server/utils/sources'
import { useAccountStore, useMemberStore } from '../../layers/studio/server/utils/users'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals } from './helpers/server-db'

stubH3Globals()
setupServerDb()
process.env.NUXT_SESSION_PASSWORD = 'access-test-password-with-32-characters'
beforeEach(resetRateLimits)

describe('the role of a session', () => {
  it('is the role of the membership of its account', async () => {
    for (const role of ['owner', 'editor', 'viewer'] as const) {
      await seedAccount(1, 'ann', role)
      await expect(getActor(asUser(1, 'ann'))).resolves.toEqual({ id: 1, login: 'ann', role })
    }
  })

  it('is anonymous for an account that is not a member of the space', async () => {
    await useAccountStore().upsertOnLogin({ id: 4, login: 'nob' })
    await expect(getActor(asUser(4, 'nob'))).resolves.toEqual({ id: 4, login: 'nob', role: 'anonymous' })
  })

  it('leaves an account that is not a member of the space signed in', async () => {
    await useAccountStore().upsertOnLogin({ id: 4, login: 'nob' })

    await expect(getAppSession(asUser(4, 'nob'))).resolves.toEqual({ user: { id: 4, login: 'nob' }, loggedIn: true, role: 'anonymous' })
    await expect(assertSignedIn(asUser(4, 'nob'))).resolves.toMatchObject({ id: 4, login: 'nob' })
  })
})

describe('the grants left to an account that is not a member of the space', () => {
  const nob = () => asUser(4, 'nob')
  beforeEach(async () => {
    await useAccountStore().upsertOnLogin({ id: 4, login: 'nob' })
    await useProjectStore().create({ title: 'Client' })
    await useDeckMeta().update('deck', { title: 'Deck', status: 'private', project: 'client' })
    await usePermissionStore().set('deck', 4, 'editor', 'boss')
    await useProjectPermissionStore().set('client', 4, 'editor', 'boss')
  })

  it('open no deck and no folder, and list none', async () => {
    await expect(gateDeckAccess(nob(), { slug: 'deck', status: 'private' })).rejects.toMatchObject({ statusCode: 401 })
    await expect(assertCanEditDeck(nob(), 'deck')).rejects.toMatchObject({ statusCode: 401 })
    await expect(assertCanShareDeck(nob(), 'deck')).rejects.toMatchObject({ statusCode: 401 })
    await expect(assertCanCreateInProject(nob(), 'client')).rejects.toMatchObject({ statusCode: 401 })
    await expect(listVisiblePresentations(nob())).resolves.toEqual([])
    await expect(listVisibleProjects(nob())).resolves.toEqual([])
  })

  it('open again once it joins the space', async () => {
    await useMemberStore().join(4, 'viewer')
    await expect(assertCanEditDeck(nob(), 'deck')).resolves.toMatchObject({ id: 4, role: 'viewer' })
    await expect(assertCanCreateInProject(nob(), 'client')).resolves.toMatchObject({ id: 4 })
  })
})

describe('assertOwner', () => {
  it('rejects an anonymous request with 401', async () => {
    await expect(assertOwner(anon())).rejects.toMatchObject({ statusCode: 401 })
  })

  it('rejects a non-owner with 403', async () => {
    await seedAccount(2, 'viewer', 'viewer')
    await expect(assertOwner(asUser(2, 'viewer'))).rejects.toMatchObject({ statusCode: 403 })
  })

  it('allows an owner', async () => {
    await seedAccount(1, 'boss', 'owner')
    await expect(assertOwner(asUser(1, 'boss'))).resolves.toMatchObject({ role: 'owner' })
  })
})

describe('assertPrivileged', () => {
  it('rejects anonymous (401) and a viewer (403), allows an editor', async () => {
    await expect(assertPrivileged(anon())).rejects.toMatchObject({ statusCode: 401 })
    await seedAccount(2, 'viewer', 'viewer')
    await expect(assertPrivileged(asUser(2, 'viewer'))).rejects.toMatchObject({ statusCode: 403 })
    await seedAccount(3, 'ed', 'editor')
    await expect(assertPrivileged(asUser(3, 'ed'))).resolves.toMatchObject({ role: 'editor' })
  })
})

describe('assertCanEditDeck', () => {
  beforeEach(async () => {
    await useDeckMeta().update('deck', { title: 'Deck' })
  })

  it('rejects anonymous with 401', async () => {
    await expect(assertCanEditDeck(anon(), 'deck')).rejects.toMatchObject({ statusCode: 401 })
  })

  it('answers a viewer who may not even view the deck as if it were absent (404)', async () => {
    await seedAccount(2, 'viewer', 'viewer')
    await expect(assertCanEditDeck(asUser(2, 'viewer'), 'deck')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('rejects a viewer who may view the deck but not edit it (403)', async () => {
    await seedAccount(2, 'viewer', 'viewer')
    await useDeckMeta().update('deck', { title: 'deck', status: 'public' })
    await expect(assertCanEditDeck(asUser(2, 'viewer'), 'deck')).rejects.toMatchObject({ statusCode: 403 })
  })

  it('allows a global editor', async () => {
    await seedAccount(3, 'ed', 'editor')
    await expect(assertCanEditDeck(asUser(3, 'ed'), 'deck')).resolves.toMatchObject({ role: 'editor' })
  })

  it('allows a viewer holding an editor grant on the deck', async () => {
    await seedAccount(2, 'viewer', 'viewer')
    await usePermissionStore().set('deck', 2, 'editor', 'boss')
    await expect(assertCanEditDeck(asUser(2, 'viewer'), 'deck')).resolves.toMatchObject({ id: 2 })
  })

  it('rejects a viewer whose grant is only viewer (403)', async () => {
    await seedAccount(2, 'viewer', 'viewer')
    await usePermissionStore().set('deck', 2, 'viewer', 'boss')
    await expect(assertCanEditDeck(asUser(2, 'viewer'), 'deck')).rejects.toMatchObject({ statusCode: 403 })
  })

  it('treats a trashed deck as absent (404), even for an owner', async () => {
    await seedAccount(1, 'boss', 'owner')
    await useDeckMeta().softDelete('deck')
    await expect(assertCanEditDeck(asUser(1, 'boss'), 'deck')).rejects.toMatchObject({ statusCode: 404 })
  })

  it('refuses a frozen or archived deck, even to an owner (403)', async () => {
    await seedAccount(1, 'boss', 'owner')
    for (const lifecycle of ['frozen', 'archived'] as const) {
      await useDeckMeta().update('deck', { lifecycle })
      await expect(assertCanEditDeck(asUser(1, 'boss'), 'deck')).rejects.toMatchObject({ statusCode: 403 })
    }
  })
})

describe('gateDeckAccess', () => {
  it('allows anyone on a public deck', async () => {
    await expect(gateDeckAccess(anon(), { slug: 'd', status: 'public' })).resolves.toBeUndefined()
  })

  it('denies an anonymous visitor on a private deck (401)', async () => {
    await expect(gateDeckAccess(anon(), { slug: 'd', status: 'private' })).rejects.toMatchObject({ statusCode: 401 })
  })

  it('allows an owner on a private deck', async () => {
    await seedAccount(1, 'boss', 'owner')
    await expect(gateDeckAccess(asUser(1, 'boss'), { slug: 'd', status: 'private' })).resolves.toBeUndefined()
  })

  it('answers a signed-in visitor on a private deck as if it did not exist (404)', async () => {
    await seedAccount(2, 'reader', 'viewer')
    // 403 would confirm the slug to whoever tried it, and the deck screen says
    // the same thing for a deck that is closed and for one that never existed.
    await expect(gateDeckAccess(asUser(2, 'reader'), { slug: 'd', status: 'private' }))
      .rejects
      .toMatchObject({ statusCode: 404 })
  })

  it('asks for a password on a semi-private deck with no grant', async () => {
    const storedHash = await hashAccessPassword('open-sesame')
    await expect(gateDeckAccess(anon(), { slug: 'd', status: 'semi-private', storedHash }))
      .rejects
      .toMatchObject({ statusCode: 401, data: { requiresPassword: true } })
  })

  it('answers a wrong posted password as the gate does, and a body without one with 400', async () => {
    const storedHash = await hashAccessPassword('open-sesame')
    await expect(unlockDeck(anon({ body: { password: 'nope' } }), { slug: 'd', status: 'semi-private', storedHash }))
      .rejects
      .toMatchObject({ statusCode: 401, data: { requiresPassword: true } })
    await expect(unlockDeck(anon({ body: {} }), { slug: 'd', status: 'semi-private', storedHash }))
      .rejects
      .toMatchObject({ statusCode: 400 })
  })

  it('ignores a password in the query string', async () => {
    const storedHash = await hashAccessPassword('open-sesame')
    const event = anon({ query: { password: 'open-sesame' } })
    await expect(gateDeckAccess(event, { slug: 'd', status: 'semi-private', storedHash }))
      .rejects
      .toMatchObject({ statusCode: 401, data: { requiresPassword: true } })
    expect(event.setCookies).toBeUndefined()
  })

  it('reopens the deck on a later request carrying that cookie', async () => {
    const storedHash = await hashAccessPassword('open-sesame')
    const cookies = { [accessCookieName('d')]: mintAccessPass('d', storedHash).value }
    await expect(gateDeckAccess(anon({ cookies }), { slug: 'd', status: 'semi-private', storedHash })).resolves.toBeUndefined()
  })

  it('still asks for the password when the cookie is a made-up value', async () => {
    const storedHash = await hashAccessPassword('open-sesame')
    const cookies = { [accessCookieName('d')]: 'granted' }
    await expect(gateDeckAccess(anon({ cookies }), { slug: 'd', status: 'semi-private', storedHash }))
      .rejects
      .toMatchObject({ statusCode: 401, data: { requiresPassword: true } })
  })

  it('refuses a cookie minted for another deck', async () => {
    const storedHash = await hashAccessPassword('open-sesame')
    const cookies = { [accessCookieName('d')]: mintAccessPass('other', storedHash).value }
    await expect(gateDeckAccess(anon({ cookies }), { slug: 'd', status: 'semi-private', storedHash }))
      .rejects
      .toMatchObject({ statusCode: 401, data: { requiresPassword: true } })
  })

  it('refuses a cookie minted before the deck password changed', async () => {
    const previous = await hashAccessPassword('open-sesame')
    const rotated = await hashAccessPassword('new-secret')
    const cookies = { [accessCookieName('d')]: mintAccessPass('d', previous).value }
    await expect(gateDeckAccess(anon({ cookies }), { slug: 'd', status: 'semi-private', storedHash: rotated }))
      .rejects
      .toMatchObject({ statusCode: 401, data: { requiresPassword: true } })
  })

  it('throttles a client that writes another X-Forwarded-For at each try', async () => {
    const storedHash = await hashAccessPassword('open-sesame')
    const forged = (i: number) => anon({ body: { password: 'nope' }, ip: '10.0.0.9', headers: { 'x-forwarded-for': `198.51.100.${i}` } })
    for (let i = 0; i < 10; i++)
      await expect(unlockDeck(forged(i), { slug: 'd', status: 'semi-private', storedHash })).rejects.toMatchObject({ statusCode: 401 })
    await expect(unlockDeck(forged(10), { slug: 'd', status: 'semi-private', storedHash })).rejects.toMatchObject({ statusCode: 429 })
  })
})
