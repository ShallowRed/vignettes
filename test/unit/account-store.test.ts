import type { SpaceStores } from '../../layers/studio/server/db/ports'
import { describe, expect, it } from 'vitest'
import { ADAPTERS, NOW, useAdapter } from './helpers/adapters'

describe.each(ADAPTERS)('account store ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const store = () => db.instance.accounts
  const user = async (id: number) => (await db.rows.select('users', { id }))[0]!
  const alice = { id: 1, login: 'alice', name: 'Alice', avatarUrl: 'https://a.example/1' }

  it('creates an id-keyed account once', async () => {
    await store().upsertOnLogin(alice)
    await store().upsertOnLogin(alice)
    await expect(db.rows.select('users')).resolves.toHaveLength(1)
    await expect(store().getAccount(1)).resolves.toEqual({ login: 'alice', sessionVersion: 0, suspension: null, closing: null })
  })

  it('refreshes the profile on login', async () => {
    await store().upsertOnLogin(alice)
    await store().upsertOnLogin({ ...alice, login: 'alice-renamed', name: 'A.' })
    expect(await user(1)).toMatchObject({ login: 'alice-renamed', name: 'A.' })
  })

  it('returns null for an unknown user', async () => {
    await expect(store().getAccount(404)).resolves.toBeNull()
  })

  it('two id-keyed accounts coexist under the provider-identity index', async () => {
    // upsertOnLogin must mirror the 0010 backfill: without a per-row providerId
    // the second insert would collide on ('github', '').
    await store().upsertOnLogin({ id: 900_000_001, login: 'dev-owner' })
    await store().upsertOnLogin({ id: 900_000_002, login: 'dev-editor' })
    await expect(db.rows.select('users')).resolves.toHaveLength(2)
  })

  it('never gives the id of a removed account again', async () => {
    await store().upsertOnLogin({ id: 50, login: 'dev-owner' })
    const eve = await store().invite({ provider: 'google', handle: 'eve@example.com' })
    await store().remove(50)
    await store().remove(eve.id)
    const zoe = await store().upsertOAuthLogin({ provider: 'google', providerId: 'sub-zoe', login: 'zoe@example.com' })
    // PostgreSQL draws the ids at random.
    if (adapter.name === 'sqlite')
      expect(zoe.id).toBeGreaterThan(eve.id)
    expect(new Set([50, eve.id, zoe.id]).size).toBe(3)
    await expect(store().getAccount(eve.id)).resolves.toBeNull()
    await expect(store().getAccount(zoe.id)).resolves.toEqual({ login: 'zoe@example.com', sessionVersion: 0, suspension: null, closing: null })
  })

  it('raises the session version when the sessions end', async () => {
    await store().upsertOnLogin(alice)
    await store().endSessions(1)
    await store().endSessions(1)
    await expect(store().getAccount(1)).resolves.toEqual({ login: 'alice', sessionVersion: 2, suspension: null, closing: null })
  })

  describe('upsertOAuthLogin', () => {
    // A realistic Google sub: 21 digits, past Number.MAX_SAFE_INTEGER: it must
    // round-trip as a string with no precision loss.
    const SUB = '104858372634859273645'
    const carol = { provider: 'google' as const, providerId: SUB, login: 'carol@example.com', name: 'Carol' }

    it('mints an internal id above existing rows for a new identity', async () => {
      await store().upsertOnLogin({ ...alice, id: 12345 })
      const { id } = await store().upsertOAuthLogin(carol)
      expect(id).toBeGreaterThan(12345)
      const row = await user(id)
      expect(row.provider).toBe('google')
      expect(row.providerId).toBe(SUB)
    })

    it('finds the account back by (provider, providerId)', async () => {
      const first = await store().upsertOAuthLogin(carol)
      const again = await store().upsertOAuthLogin({ ...carol, name: 'C.' })
      expect(again).toEqual({ id: first.id })
      expect((await user(first.id)).name).toBe('C.')
    })

    it('keeps the last address the provider gave, and clears it for an account without a verified one', async () => {
      const signIn = async (email?: string | null) => (await user((await store().upsertOAuthLogin({ provider: 'github', providerId: '77', login: 'dana', email })).id)).email
      expect(await signIn('dana@example.org')).toBe('dana@example.org')
      expect(await signIn()).toBe('dana@example.org')
      expect(await signIn(null)).toBeNull()
      expect(await signIn('dana@example.net')).toBe('dana@example.net')
    })

    it('makes the first account of the instance alone an owner of the first space', async () => {
      const first = await store().upsertOAuthLogin(carol, { firstIsOwner: true })
      await expect(db.stores.members.roleOf(first.id)).resolves.toBe('owner')
      const second = await store().upsertOAuthLogin({ provider: 'github', providerId: '7', login: 'dave' }, { firstIsOwner: true })
      await expect(db.stores.members.roleOf(second.id)).resolves.toBeNull()
    })

    it('gives the first account no role unless asked', async () => {
      const { id } = await store().upsertOAuthLogin(carol)
      await expect(db.stores.members.roleOf(id)).resolves.toBeNull()
    })

    it('counts an invited account, so a guest signing in first is not the first', async () => {
      await store().invite({ provider: 'google', handle: 'dave@example.com' })
      const { id } = await store().upsertOAuthLogin(carol, { firstIsOwner: true })
      await expect(db.stores.members.roleOf(id)).resolves.toBeNull()
    })

    it('keeps no first account when its role is not written, so that the next login owns the instance', async () => {
      await db.execute('alter table space_members rename to space_members_away')
      try {
        await expect(store().upsertOAuthLogin(carol, { firstIsOwner: true })).rejects.toThrow()
      }
      finally {
        await db.execute('alter table space_members_away rename to space_members')
      }
      await expect(db.rows.select('users')).resolves.toEqual([])
      const { id } = await store().upsertOAuthLogin(carol, { firstIsOwner: true })
      await expect(db.stores.members.roleOf(id)).resolves.toBe('owner')
    })

    it('keeps github and google identities with the same numeric tail distinct', async () => {
      const a = await store().upsertOAuthLogin({ provider: 'github', providerId: '42', login: 'gh-42' })
      const b = await store().upsertOAuthLogin({ provider: 'google', providerId: '42', login: 'g42@example.com' })
      expect(a.id).not.toBe(b.id)
    })
  })

  describe('invite', () => {
    it('pre-provisions a stub, normalized and flagged invited', async () => {
      const account = await store().invite({ provider: 'google', handle: '  Dave@Example.COM ' })
      expect(account).toMatchObject({ login: 'dave@example.com', invited: true })
    })

    it('is idempotent and never resets an existing account', async () => {
      const first = await store().invite({ provider: 'google', handle: 'dave@example.com' })
      const again = await store().invite({ provider: 'google', handle: 'dave@example.com' })
      expect(again.id).toBe(first.id)
    })

    it('claim at first verified login: same id, real sub installed', async () => {
      const stub = await store().invite({ provider: 'google', handle: 'dave@example.com' })
      const identity = { provider: 'google' as const, providerId: '999999999999999999999', login: 'dave@example.com', name: 'Dave' }
      const claimed = await store().upsertOAuthLogin(identity, { claimInvited: true })
      // Grants attached to the invited account apply: it IS the same account.
      expect(claimed).toEqual({ id: stub.id })
      const relogin = await store().upsertOAuthLogin(identity)
      expect(relogin.id).toBe(stub.id)
      expect((await user(stub.id)).providerId).toBe(identity.providerId)
    })

    it('gmail spellings of one inbox are one account: dedupe and claim', async () => {
      // Gmail ignores dots and +suffixes; googlemail.com aliases gmail.com.
      const stub = await store().invite({ provider: 'google', handle: 'marie.durand@gmail.com' })
      const again = await store().invite({ provider: 'google', handle: 'mariedurand+test@googlemail.com' })
      expect(again.id).toBe(stub.id)
      // Google reports a canonical spelling that differs from the invited one.
      const claimed = await store().upsertOAuthLogin(
        { provider: 'google', providerId: '31415926535897932384', login: 'mariedurand@gmail.com' },
        { claimInvited: true },
      )
      expect(claimed.id).toBe(stub.id)
      // The stored login becomes the canonical spelling.
      expect((await user(stub.id)).login).toBe('mariedurand@gmail.com')
    })

    it('keeps dots significant outside gmail', async () => {
      const a = await store().invite({ provider: 'google', handle: 'a.b@example.com' })
      const b = await store().invite({ provider: 'google', handle: 'ab@example.com' })
      expect(a.id).not.toBe(b.id)
    })

    it('inviting a spelling of an already-claimed inbox returns the real account', async () => {
      const real = await store().upsertOAuthLogin({ provider: 'google', providerId: '271828182845904523536', login: 'mariedurand2@gmail.com' })
      const invited = await store().invite({ provider: 'google', handle: 'marie.durand2@gmail.com' })
      expect(invited).toMatchObject({ id: real.id, invited: false })
    })

    it('an unverified email cannot inherit the invitation (fail closed)', async () => {
      await store().invite({ provider: 'google', handle: 'dave@example.com' })
      // Without claimInvited the insert collides on the unique login, and the
      // login fails with no second account.
      await expect(store().upsertOAuthLogin({ provider: 'google', providerId: '111', login: 'dave@example.com' })).rejects.toThrow()
    })

    it('a github username invitation is claimed case-insensitively', async () => {
      const stub = await store().invite({ provider: 'github', handle: 'shallowred' })
      expect(stub).toMatchObject({ login: 'shallowred', invited: true })
      // GitHub reports the canonical casing at login; usernames match either way.
      const claimed = await store().upsertOAuthLogin({ provider: 'github', providerId: '4242', login: 'ShallowRed' }, { claimInvited: true })
      expect(claimed.id).toBe(stub.id)
      expect((await user(stub.id)).login).toBe('ShallowRed')
    })

    it('github and google invitations for lookalike handles stay distinct', async () => {
      const gh = await store().invite({ provider: 'github', handle: 'dave' })
      const gg = await store().invite({ provider: 'google', handle: 'dave@gmail.com' })
      expect(gh.id).not.toBe(gg.id)
    })
  })

  describe('remove', () => {
    it('deletes the account with its membership and every grant it holds', async () => {
      const account = await store().invite({ provider: 'google', handle: 'gone@example.com' })
      await db.stores.members.setRole(account.id, 'viewer')
      await db.stores.deckGrants.set('deck', account.id, 'viewer', 'unknown')
      await expect(store().remove(account.id)).resolves.toBe(true)
      await expect(store().getAccount(account.id)).resolves.toBeNull()
      await expect(db.stores.members.roleOf(account.id)).resolves.toBeNull()
      await expect(db.stores.deckGrants.get('deck', account.id)).resolves.toBeNull()
    })

    it('reports an unknown id', async () => {
      await expect(store().remove(404)).resolves.toBe(false)
    })

    it('empties its name where it published, edited and shared, whatever its login was then, and keeps the texts', async () => {
      const bob = { id: 2, login: 'bob' }
      await store().upsertOnLogin(alice)
      await store().upsertOnLogin(bob)
      await db.stores.content.writer.save({ slug: 'deck', raw: '# One', actor: alice, accessFromText: true })
      await db.stores.content.writer.save({ slug: 'deck', raw: '# Two', actor: bob, accessFromText: true })
      await db.stores.snapshots.add('deck', { raw: '# Draft', authors: [bob, alice, 'content-token'] })
      await db.stores.projectGrants.set('folder', 2, 'viewer', alice)
      await db.stores.deckGrants.set('deck', 2, 'viewer', alice)
      await store().upsertOnLogin({ ...alice, login: 'alice-renamed' })

      await store().remove(1)

      expect(await db.stores.versionHistory.list('deck')).toEqual([expect.objectContaining({ publishedBy: 'bob' }), expect.objectContaining({ publishedBy: null })])
      expect(await db.stores.snapshots.list('deck')).toEqual([expect.objectContaining({ authors: ['bob', null, 'content-token'] })])
      expect(await db.stores.deckGrants.listForDeck('deck')).toEqual([expect.objectContaining({ userId: 2, grantedBy: null })])
      expect(await db.stores.projectGrants.listForProject('folder')).toEqual([expect.objectContaining({ userId: 2, grantedBy: null })])
      expect((await db.rows.select('deckVersions', { raw: '# One' }))[0]).toMatchObject({ publishedBy: '', publishedById: null })
      expect((await db.rows.select('deckDraftSnapshots'))[0]).toMatchObject({ authors: ['bob', '', 'content-token'], authorIds: [2, null, null] })
    })

    it('empties the rows that a server before the ids wrote under its login', async () => {
      await store().upsertOnLogin(alice)
      await db.rows.insert('decks', { slug: 'deck', title: 'Deck', createdAt: NOW, updatedAt: NOW })
      await db.rows.insert('deckVersions', { deckSlug: 'deck', raw: '# One', publishedBy: 'alice', publishedAt: NOW })
      await db.rows.insert('deckDraftSnapshots', { deckSlug: 'deck', raw: '# Draft', authors: ['alice', 'bob'], createdAt: NOW })
      await store().remove(1)
      expect((await db.rows.select('deckVersions'))[0]).toMatchObject({ publishedBy: '' })
      expect((await db.rows.select('deckDraftSnapshots'))[0]).toMatchObject({ authors: ['', 'bob'] })
    })

    it('leaves the work of a script to it when an account has the same login', async () => {
      const account = { id: 5, login: 'content-push' }
      await store().upsertOnLogin(account)
      await db.stores.content.writer.save({ slug: 'deck', raw: '# Script', actor: 'content-push', accessFromText: true })
      await db.stores.content.writer.save({ slug: 'deck', raw: '# Account', actor: account, accessFromText: true })
      await db.stores.snapshots.add('deck', { raw: '# Draft', authors: ['content-push'] })
      await store().remove(5)
      expect((await db.stores.versionHistory.list('deck')).map(version => version.publishedBy)).toEqual([null, 'content-push'])
      expect((await db.stores.snapshots.list('deck'))[0]!.authors).toEqual(['content-push'])
    })
  })
})

/**
 * The rows of alice in a space: a membership, a grant on a deck and a folder,
 * a comment thread on the deck, and what it published, edited and shared.
 */
const ALICE = { id: 1, login: 'alice' }

async function seedAlice(stores: SpaceStores): Promise<void> {
  await stores.members.setRole(1, 'editor')
  await stores.content.writer.save({ slug: 'deck', raw: '# Deck', actor: ALICE, accessFromText: true })
  await stores.snapshots.add('deck', { raw: '# Draft', authors: [ALICE] })
  await stores.deckGrants.set('deck', 1, 'viewer', 'unknown')
  await stores.projectGrants.set('folder', 1, 'viewer', 'unknown')
  await stores.deckGrants.set('deck', 2, 'viewer', ALICE)
  await stores.projectGrants.set('folder', 2, 'viewer', ALICE)
  const [version] = await stores.versionHistory.list('deck')
  const thread = await stores.comments.createThread({ deckSlug: 'deck', versionId: version!.id, versionNumber: 1, slideIndexH: 0, slideIndexV: 0, slideSlug: null, slideTitle: null, frameIndex: null, frameKind: null, frameSrc: null, frameLabel: null, xRatio: 0.5, yRatio: 0.5, body: 'Note', authorUserId: 1, authorLogin: 'alice', at: NOW }, 10)
  expect(thread.ok).toBe(true)
}

describe('account store (pglite), an account member of two spaces', () => {
  const db = useAdapter(ADAPTERS.find(adapter => adapter.name === 'pglite')!)

  it('removes its memberships, grants and identity on the decks and folders of the same slug in each space, then the account', async () => {
    const spaces = [db.inSpace(1), db.inSpace(await db.addSpace())]
    await db.instance.accounts.upsertOnLogin(ALICE)
    await db.instance.accounts.upsertOnLogin({ id: 2, login: 'bob' })
    for (const stores of spaces)
      await seedAlice(stores)

    await expect(db.instance.accounts.remove(1)).resolves.toBe(true)

    await expect(db.instance.accounts.getAccount(1)).resolves.toBeNull()
    for (const stores of spaces) {
      await expect(stores.members.roleOf(1)).resolves.toBeNull()
      await expect(stores.deckGrants.get('deck', 1)).resolves.toBeNull()
      await expect(stores.projectGrants.get('folder', 1)).resolves.toBeNull()
      expect(await stores.comments.listForDeck('deck')).toEqual([expect.objectContaining({ authorUserId: null, authorLogin: null })])
      expect(await stores.versionHistory.list('deck')).toEqual([expect.objectContaining({ publishedBy: null })])
      expect(await stores.snapshots.list('deck')).toEqual([expect.objectContaining({ authors: [null] })])
      expect(await stores.deckGrants.listForDeck('deck')).toEqual([expect.objectContaining({ userId: 2, grantedBy: null })])
      expect(await stores.projectGrants.listForProject('folder')).toEqual([expect.objectContaining({ userId: 2, grantedBy: null })])
    }
  })
})
