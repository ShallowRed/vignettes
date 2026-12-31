import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { anon, asUser, bearer, seedAccount, sessionCookie, setupServerDb, stubH3Globals } from './helpers/server-db'

// The ticket of the frame of the editor, from the route that gives it to the
// upgrade that spends it, over the real schema.
stubH3Globals()
setupServerDb()
const HOUR = 60 * 60 * 1000
vi.stubGlobal('useRuntimeConfig', () => ({ session: { maxAge: 8 * 60 * 60, seal: { ttl: 2 * HOUR } }, public: {} }))
// The studio answers the route of the ticket.
vi.stubGlobal('getRequestURL', () => new URL('http://localhost'))
process.env.NUXT_SESSION_PASSWORD = 'edit-ticket-password-with-32-characters'

const { getActor, sessionForTicket } = await import('../../layers/studio/server/utils/actor')
const { mintDeckTicket } = await import('../../layers/studio/server/utils/deck-pass')
const { redeemEditTicket, mintEditTicket } = await import('../../layers/studio/server/utils/edit-ticket')
const { useDeckMeta, usePermissionStore } = await import('../../layers/studio/server/utils/sources')
const { mintToken, useTokenStore } = await import('../../layers/studio/server/utils/personal-token')
const { useAccountStore } = await import('../../layers/studio/server/utils/users')
const { withSpace } = await import('../../layers/studio/server/utils/space')
const { default: collab } = await import('../../layers/studio/server/routes/collab')
const { default: giveTicket } = await import('../../layers/studio/server/api/presentations/[slug]/edit-ticket.post')

const DECKS = 'http://decks.localhost'
const ANA = { id: 7, login: 'ana', sessionVersion: 0 }

const ask = async (event: any) => (await giveTicket(event) as { ticket: string }).ticket
const ana = (slug = 'deck') => asUser(7, 'ana', { params: { slug } })

/** The upgrade of a socket of the deck origin, with what it leaves to the peer. */
async function knock(ticket: string | null, { deck = 'deck', origin = DECKS, instance = DECKS, cookie = '' } = {}) {
  const query = new URLSearchParams({ deck, ...(ticket !== null && { ticket }) })
  const request = Object.assign(new Request(`${instance}/collab?${query}`), { context: {} as Record<string, any> })
  // `Request` drops the headers that a page may not set.
  Object.defineProperty(request, 'headers', { value: new Headers([['origin', origin], ...(cookie ? [['cookie', cookie] as [string, string]] : [])]) })
  await collab.upgrade!(request as any)
  return request.context
}

beforeEach(async () => {
  process.env.NUXT_STUDIO_URL = 'http://localhost'
  process.env.NUXT_PUBLIC_DECKS_URL = DECKS
  await useDeckMeta().update('deck', { title: 'Deck' })
  await useDeckMeta().update('other', { title: 'Other' })
  await seedAccount(7, 'ana', 'viewer')
  await usePermissionStore().set('deck', 7, 'editor', 'boss')
})
afterEach(() => {
  vi.useRealTimers()
  delete process.env.NUXT_STUDIO_URL
  delete process.env.NUXT_PUBLIC_DECKS_URL
})

describe('the route of the ticket', () => {
  it('gives one to whoever may edit the deck', async () => {
    await expect(redeemEditTicket(await ask(ana()), 'deck')).resolves.toMatchObject({ identity: ANA })
  })

  it('gives one again to a person who signed out everywhere, then in', async () => {
    await useAccountStore().endSessions(7)
    const again = asUser(7, 'ana', { params: { slug: 'deck' }, session: { user: { ...ANA, sessionVersion: 1 } } })
    await expect(knock(await ask(again))).resolves.toMatchObject({ editPass: { identity: { ...ANA, sessionVersion: 1 } } })
  })

  it('gives none to a reader, a visitor or a token', async () => {
    await usePermissionStore().set('deck', 7, 'viewer', 'boss')
    await expect(ask(ana())).rejects.toMatchObject({ statusCode: 403 })
    await expect(ask(anon({ params: { slug: 'deck' } }))).rejects.toMatchObject({ statusCode: 401 })
    const { secret, tokenHash, prefix } = mintToken()
    await useTokenStore().create(7, { name: 'CLI', scope: 'write', tokenHash, prefix, expiresAt: new Date(Date.now() + HOUR) }, new Date())
    await expect(ask(bearer(secret, { method: 'POST', path: '/api/presentations/deck/edit-ticket', params: { slug: 'deck' } }))).rejects.toMatchObject({ statusCode: 403 })
  })
})

describe('an edit ticket', () => {
  it('opens a socket of the deck origin once', async () => {
    const ticket = await ask(ana())
    await expect(knock(ticket)).resolves.toMatchObject({ editPass: { identity: ANA } })
    await expect(knock(ticket)).rejects.toMatchObject({ status: 401 })
  })

  it('opens a socket of an instance with one origin too', async () => {
    delete process.env.NUXT_PUBLIC_DECKS_URL
    await expect(knock(await ask(ana()), { origin: 'http://localhost', instance: 'http://localhost' })).resolves.toMatchObject({ editPass: { identity: ANA } })
  })

  it('expires after a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const ticket = await ask(ana())
    vi.advanceTimersByTime(61 * 1000)
    await expect(knock(ticket)).rejects.toMatchObject({ status: 401 })
  })

  it('opens neither another deck nor a deck of the same slug in another space', async () => {
    await usePermissionStore().set('other', 7, 'editor', 'boss')
    await expect(knock(await ask(ana()), { deck: 'other' })).rejects.toMatchObject({ status: 401 })
    const elsewhere = await withSpace(2, () => mintEditTicket(ANA, 'deck', Date.now() + HOUR))
    await expect(knock(elsewhere)).rejects.toMatchObject({ status: 401 })
  })

  it('is no ticket when it is forged, or made for the page of the deck', async () => {
    await expect(knock('Fe26.2**forged')).rejects.toMatchObject({ status: 401 })
    await expect(knock('')).rejects.toMatchObject({ status: 401 })
    await expect(knock(await mintDeckTicket(ANA, 'deck', Date.now() + HOUR))).rejects.toMatchObject({ status: 401 })
  })

  it('opens nothing once the person has lost the right, or their session, or their account is suspended', async () => {
    const early = [await ask(ana()), await ask(ana())] as const
    await usePermissionStore().set('deck', 7, 'viewer', 'boss')
    await expect(knock(early[0])).rejects.toMatchObject({ status: 401 })
    await usePermissionStore().set('deck', 7, 'editor', 'boss')
    await useAccountStore().endSessions(7)
    await expect(knock(early[1])).rejects.toMatchObject({ status: 401 })
    await expect(knock(await mintEditTicket({ ...ANA, sessionVersion: 1 }, 'deck', Date.now() + HOUR))).resolves.toBeDefined()
    await useAccountStore().setSuspension(7, 'Hameçonnage')
    await expect(knock(await mintEditTicket({ ...ANA, sessionVersion: 1 }, 'deck', Date.now() + HOUR))).rejects.toMatchObject({ status: 401 })
  })

  it('holds the version of the session that asks for it, which a sign-out everywhere may just have ended', async () => {
    const event = asUser(7, 'ana', { context: {}, params: { slug: 'deck' } })
    await getActor(event)
    await useAccountStore().endSessions(7)
    const ticket = await sessionForTicket(event).then(session => mintEditTicket(session!.identity, 'deck', session!.endsAt))
    await expect(knock(ticket)).rejects.toMatchObject({ status: 401 })
  })

  it('decides alone who edits, whatever session comes with it', async () => {
    const studio = 'http://localhost'
    const cookie = await sessionCookie(7, 'ana')
    await seedAccount(8, 'bob', 'viewer')
    await usePermissionStore().set('other', 7, 'editor', 'boss')
    await expect(knock(null, { origin: studio, instance: studio, cookie })).resolves.toEqual({ account: 7 })
    const refused = ['', 'Fe26.2**forged', await ask(ana('other')), await mintEditTicket({ id: 8, login: 'bob', sessionVersion: 0 }, 'deck', Date.now() + HOUR)]
    for (const ticket of refused)
      await expect(knock(ticket, { origin: studio, instance: studio, cookie })).rejects.toMatchObject({ status: 401 })
    await usePermissionStore().set('deck', 8, 'editor', 'boss')
    await expect(knock(await ask(ana()), { cookie: await sessionCookie(8, 'bob') })).resolves.toMatchObject({ editPass: { identity: ANA } })
  })

  it('lasts as long as an idle session, and no longer than the session that asked for it', async () => {
    const lasts = async (left: number) => {
      const pass = await redeemEditTicket(await mintEditTicket(ANA, 'deck', Date.now() + left), 'deck')
      return pass && Math.round((pass.endsAt - Date.now()) / 1000)
    }
    await expect(lasts(8 * HOUR)).resolves.toBe(2 * 60 * 60)
    await expect(lasts(HOUR)).resolves.toBe(60 * 60)
    await expect(lasts(-1)).resolves.toBeNull()
  })
})

describe('a socket of the deck origin', () => {
  it('needs a ticket, whatever cookie it carries', async () => {
    await expect(knock(null, { cookie: await sessionCookie(7, 'ana') })).rejects.toMatchObject({ status: 403 })
  })

  it('is refused to a page of another origin, with a ticket too', async () => {
    await expect(knock(await ask(ana()), { origin: 'https://other.example' })).rejects.toMatchObject({ status: 403 })
    await expect(knock(await ask(ana()), { origin: 'http://localhost' })).rejects.toMatchObject({ status: 403 })
  })
})
