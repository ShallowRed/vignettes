import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { unlockDeck } from '../../layers/studio/server/utils/access'
import { hitRateLimit, resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDeckMeta, useProjectStore } from '../../layers/studio/server/utils/sources'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals } from './helpers/server-db'

stubH3Globals()
setupServerDb()
process.env.NUXT_SESSION_PASSWORD = 'security-log-password-with-32-characters'

const { default: logout } = await import('../../layers/studio/server/routes/auth/logout')
const { default: changeRole } = await import('../../layers/studio/server/api/admin/users/[id].patch')
const { default: removeUser } = await import('../../layers/studio/server/api/admin/users/[id].delete')
const { default: setGrant } = await import('../../layers/studio/server/api/admin/decks/[slug]/permissions/[userId].put')
const { default: removeGrant } = await import('../../layers/studio/server/api/admin/decks/[slug]/permissions/[userId].delete')
const { default: setFolderGrant } = await import('../../layers/studio/server/api/admin/projects/[slug]/permissions/[userId].put')
const { default: patchDeck } = await import('../../layers/studio/server/api/admin/decks/[slug].patch')

let lines: string[]
beforeEach(async () => {
  resetRateLimits()
  lines = []
  vi.spyOn(console, 'info').mockImplementation((line: string) => {
    lines.push(line)
  })
  await seedAccount(1, 'boss', 'owner')
  await seedAccount(2, 'alice', 'editor')
  await useDeckMeta().update('deck', { title: 'Deck' })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

const boss = (over: Record<string, unknown> = {}) => asUser(1, 'boss', { ip: '203.0.113.7', ...over })

describe('the security log', () => {
  it('writes a line for a logout, a role change and the removal of an account', async () => {
    await changeRole(boss({ params: { id: '2' }, body: { role: 'viewer' } }))
    await removeUser(boss({ params: { id: '2' } }))
    await logout(boss({ method: 'POST' }))
    expect(lines).toEqual([
      '[security] role-change account=2 role=viewer by boss from 203.0.113.7',
      '[security] account-removal account=2 by boss from 203.0.113.7',
      '[security] logout account=1 by boss from 203.0.113.7',
    ])
  })

  it('writes a line for a member who leaves a space, on an instance with the space addresses', async () => {
    vi.stubEnv('NUXT_SPACE_ADDRESSES', '1')
    await removeUser(boss({ params: { id: '2' } }))
    expect(lines).toEqual(['[security] membership-removal account=2 by boss from 203.0.113.7'])
  })

  it('writes a line for a grant given and taken back, on a deck and on a folder', async () => {
    const until = new Date(Date.now() + 86_400_000).toISOString()
    await setGrant(boss({ params: { slug: 'deck', userId: '2' }, body: { role: 'editor', expiresAt: until } }))
    await removeGrant(boss({ params: { slug: 'deck', userId: '2' } }))
    await setFolderGrant(boss({ params: { slug: 'atelier', userId: '2' }, body: { role: 'viewer' } }))
    expect(lines).toEqual([
      `[security] grant-change deck=deck account=2 role=editor until=${until} by boss from 203.0.113.7`,
      '[security] grant-change deck=deck account=2 role=none by boss from 203.0.113.7',
      '[security] grant-change folder=atelier account=2 role=viewer by boss from 203.0.113.7',
    ])
  })

  it('writes the change of a deck password and the lockout of a client, never the password', async () => {
    await patchDeck(boss({ params: { slug: 'deck' }, body: { status: 'semi-private', accessPassword: 'open-sesame' } }))
    const gate = { slug: 'deck', status: 'semi-private' as const, storedHash: `${'0'.repeat(32)}:${'0'.repeat(128)}` }
    for (let i = 0; i < 10; i++)
      hitRateLimit('unlock:198.51.100.4:1:deck', 10, 60_000)
    await expect(unlockDeck(anon({ ip: '198.51.100.4', body: { password: 'guess-1234' } }), gate)).rejects.toMatchObject({ statusCode: 429 })
    expect(lines).toEqual([
      '[security] deck-status-change deck=deck from=private to=semi-private by boss from 203.0.113.7',
      '[security] deck-password-change deck=deck password=set by boss from 203.0.113.7',
      '[security] deck-password-lockout deck=deck by anonymous from 198.51.100.4',
    ])
    expect(lines.join('\n')).not.toMatch(/open-sesame|guess-1234/)
  })

  it('writes the change of a deck status, and no line for a status the deck already has', async () => {
    await patchDeck(boss({ params: { slug: 'deck' }, body: { status: 'public' } }))
    await patchDeck(boss({ params: { slug: 'deck' }, body: { status: 'public', variantLabel: 'FR' } }))
    expect(lines).toEqual([
      '[security] deck-status-change deck=deck from=private to=public by boss from 203.0.113.7',
      '[catalog] boss set deck: variantLabel=FR',
    ])
  })

  it('writes the change of a deck folder, and keeps on one line a catalog line whose family holds a line break', async () => {
    await useProjectStore().create({ title: 'Client' })
    await patchDeck(boss({ params: { slug: 'deck' }, body: { project: 'client', family: 'Conf\n[security] login by boss' } }))
    await patchDeck(boss({ params: { slug: 'deck' }, body: { project: null, family: null } }))
    expect(lines).toEqual([
      '[security] deck-folder-change deck=deck from=null to=client by boss from 203.0.113.7',
      '[catalog] boss set deck: family="Conf\\n[security] login by boss"',
      '[security] deck-folder-change deck=deck from=client to=null by boss from 203.0.113.7',
      '[catalog] boss set deck: family=null',
    ])
  })
})
