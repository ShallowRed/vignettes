import { Buffer } from 'node:buffer'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { accessCookieName, mintAccessPass } from '../../layers/studio/server/utils/access-pass'
import { useSnapshotStore } from '../../layers/studio/server/utils/collab'
import { useInstanceStores, useStores } from '../../layers/studio/server/utils/db'
import { storeMedia } from '../../layers/studio/server/utils/media-store'
import { hashAccessPassword } from '../../layers/studio/server/utils/password'
import { mintToken, useTokenStore } from '../../layers/studio/server/utils/personal-token'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { useDbContent, useDeckMeta, usePermissionStore, useProjectStore } from '../../layers/studio/server/utils/sources'
import { anon, asUser, bearer, seedAccount, setupServerDb, stubH3Globals, testRows } from './helpers/server-db'

// A space that does not publish, whose rows and texts hold a public status and
// a password, as they do once the operator takes the right to publish back.
stubH3Globals()
setupServerDb()
process.env.NUXT_SESSION_PASSWORD = 'space-without-publication-password'

const SERVER = fileURLToPath(new URL('../../layers/studio/server/', import.meta.url))
/** In the title and the text of each deck: no answer to a person without a right holds it. */
const SECRET = 'Confidentiel'
const IMAGE = '0123456789abcdef0123456789abcdef.png'
const PASSWORD = 'open-sesame'
const OPEN = 'open'
/** The decks that would open without a right in a space that publishes. */
const DECKS = [OPEN, 'locked', 'legacy', 'bundled']

type Fields = Record<string, any>
/** What a request to a route sends for a deck; the owner gets `SECRET` from it unless `named` is false. */
interface DeckRoute { request: (slug: string) => Fields, named?: false }
const bySlug = (path: string, fields: Fields = {}): DeckRoute => ({ request: slug => ({ path: path.replace(':slug', slug), params: { slug }, ...fields }) })

let ids: { version: Record<string, number>, snapshot: Record<string, number> }

/** The routes that read a deck, and how to ask each for one. */
const DECK_ROUTES: Record<string, DeckRoute> = {
  'api/presentations.get.ts': { request: () => ({ path: '/api/presentations' }) },
  'api/projects.get.ts': { request: () => ({ path: '/api/projects' }) },
  'api/presentations/[slug].get.ts': bySlug('/api/presentations/:slug'),
  'api/presentations/[slug]/viewer.get.ts': bySlug('/api/presentations/:slug/viewer'),
  'api/presentations/[slug]/markdown.get.ts': bySlug('/api/presentations/:slug/markdown'),
  'api/presentations/[slug]/history.get.ts': { ...bySlug('/api/presentations/:slug/history'), named: false },
  'api/presentations/[slug]/versions/[id].get.ts': { request: slug => ({ path: `/api/presentations/${slug}/versions/1`, params: { slug, id: String(ids.version[slug]) } }) },
  'api/presentations/[slug]/snapshots/[id].get.ts': { request: slug => ({ path: `/api/presentations/${slug}/snapshots/1`, params: { slug, id: String(ids.snapshot[slug]) } }) },
  'api/presentations/[slug]/comments/index.get.ts': { ...bySlug('/api/presentations/:slug/comments'), named: false },
  'api/p/[alias].get.ts': { request: slug => ({ path: `/api/p/${slug}-alias`, params: { alias: `${slug}-alias` } }) },
  'api/auth/deck.get.ts': { request: slug => ({ path: '/api/auth/deck', query: { page: `/slides/${slug}` } }), named: false },
  'api/content/decks.get.ts': { request: slug => ({ path: '/api/content/decks', query: { slugs: slug } }) },
  'api/admin/trash/index.get.ts': { request: () => ({ path: '/api/admin/trash' }) },
  'api/admin/decks/[slug]/permissions.get.ts': { ...bySlug('/api/admin/decks/:slug/permissions'), named: false },
  'api/admin/projects/[slug]/permissions.get.ts': { request: () => ({ path: '/api/admin/projects/dossier/permissions', params: { slug: 'dossier' } }), named: false },
  'routes/media/[...path].ts': { request: () => ({ path: `/media/${IMAGE}`, params: { path: IMAGE } }) },
  'routes/images/[...path].ts': { request: () => ({ path: '/images/plan.svg', params: { path: 'plan.svg' } }) },
}

/** The routes that read no deck, or that another check of this file or of `media-access.test.ts` covers. */
const OTHER_ROUTES: Record<string, string> = {
  'api/account/index.get.ts': 'the account and its spaces',
  'api/admin/users.get.ts': 'the accounts',
  'api/auth/providers.get.ts': 'the sign-in providers',
  'api/auth/session.get.ts': 'the session',
  'api/pictograms.get.ts': 'the pictograms of the themes',
  'api/recette/branch.get.ts': 'the acceptance kit of the first space, for its owner',
  'api/recette/captures/[...key].get.ts': 'the acceptance kit of the first space, for its owner',
  'api/recette/status.get.ts': 'the acceptance kit of the first space, for its owner',
  'api/spaces/[id]/archive.get.ts': 'the decks of a closed space, for its owner',
  'api/spaces/index.get.ts': 'what the account may create',
  'api/templates.get.ts': 'the templates of the instance',
  'api/themes/version-gaps.get.ts': 'the themes',
  'api/tokens/current.get.ts': 'the token of the account',
  'api/tokens/index.get.ts': 'the tokens of the account',
  'routes/auth/dev-login.get.ts': 'the sign-in',
  'routes/auth/github.get.ts': 'the sign-in',
  'routes/auth/google.get.ts': 'the sign-in',
  'routes/auth/logout.ts': 'the sign-in',
  'routes/auth/recette.ts': 'the sign-in',
  'routes/backgrounds/[...path].ts': 'the files of the themes',
  'routes/pictograms/[...path].ts': 'the files of the themes',
  'routes/themes/[...path].ts': 'the files of the themes',
  'routes/collab.ts': 'the draft, for whoever may edit the deck (`canActorEditDeck`)',
  'routes/deck-pass.get.ts': 'a redirection to the page of a deck, which reads the deck by the routes above',
  'routes/frozen/[...path].ts': 'a bundle, below',
}

const workdir = mkdtempSync(join(tmpdir(), 'space-without-publication-'))
const cwd = process.cwd()
const handlers: Record<string, (event: any) => unknown> = {}
let hash: string
beforeAll(async () => {
  process.chdir(workdir)
  hash = await hashAccessPassword(PASSWORD)
  mkdirSync(join(workdir, '.frozen', 'bundled'), { recursive: true })
  writeFileSync(join(workdir, '.frozen', 'bundled', 'index.html'), `<h1>${SECRET}</h1>`)
  mkdirSync(join(workdir, 'presentations', 'assets', 'images'), { recursive: true })
  writeFileSync(join(workdir, 'presentations', 'assets', 'images', 'plan.svg'), `<svg>${SECRET}</svg>`)
  for (const file of [...Object.keys(DECK_ROUTES), 'routes/frozen/[...path].ts', 'api/presentations/[slug]/unlock.post.ts', 'api/p/[alias]/unlock.post.ts'])
    handlers[file] = (await import(/* @vite-ignore */ `${SERVER}${file}`)).default
})

const textOf = (slug: string, status: string) => `---\ntitle: ${SECRET} ${slug}\nstatus: ${status}\n---\n\n# ${SECRET}\n\n![](/media/${IMAGE})\n\n![](/images/plan.svg)\n`

let secret: string
beforeEach(async () => {
  resetRateLimits()
  await seedAccount(1, 'ann', 'owner')
  await seedAccount(10, 'bob', 'viewer')
  await seedAccount(11, 'zoe', 'viewer')
  await useProjectStore().create({ slug: 'dossier', title: SECRET })
  await storeMedia(IMAGE, Buffer.from(SECRET), 'image/png')
  for (const slug of [...DECKS, 'trashed']) {
    await useDbContent().writer.save({ slug, raw: textOf(slug, slug === 'locked' ? 'semi-private' : 'public'), actor: 'unknown', accessFromText: true })
    await useDeckMeta().update(slug, { alias: `${slug}-alias`, family: 'famille', project: 'dossier' })
    await useSnapshotStore().add(slug, { raw: textOf(slug, 'public'), authors: ['unknown'] })
  }
  await useDeckMeta().update('locked', { accessPasswordHash: hash })
  await useDeckMeta().setLifecycle('bundled', { lifecycle: 'frozen', frozenBundle: 'bundled' }, { lifecycle: 'live' })
  await useDeckMeta().softDelete('trashed')
  await testRows().update('decks', { managed: false }, { slug: 'legacy' })
  const versions = await testRows().select('deckVersions')
  const snapshots = await testRows().select('deckDraftSnapshots')
  const idsOf = (rows: any[]) => Object.fromEntries(rows.map(row => [row.deckSlug, row.id]))
  ids = { version: idsOf(versions), snapshot: idsOf(snapshots) }
  await usePermissionStore().set(OPEN, 11, 'viewer', 'ann')
  const token = mintToken()
  secret = token.secret
  await useTokenStore().create(10, { name: 'CLI', scope: 'read', tokenHash: token.tokenHash, prefix: token.prefix, expiresAt: new Date(Date.now() + 86_400_000) }, new Date())
  await useInstanceStores().spaces.setPublishes(1, false)
})

afterAll(() => {
  process.chdir(cwd)
  rmSync(workdir, { recursive: true, force: true })
})

/** The people without a right on a deck, by the request each sends. */
const STRANGERS: Record<string, (fields: Fields) => any> = {
  'a visitor': fields => anon(fields),
  'an account without a right': fields => asUser(10, 'bob', fields),
  'the token of that account': fields => bearer(secret, { method: 'GET', ...fields }),
  'a visitor with the cookie of the password': fields => anon({ ...fields, cookies: { [accessCookieName('locked')]: mintAccessPass('locked', hash).value } }),
}
const owner = (fields: Fields) => asUser(1, 'ann', fields)
const reader = (fields: Fields) => asUser(11, 'zoe', fields)

/** What a route answers, as text; `refused` for an error of the 4xx range. */
async function answer(file: string, event: any): Promise<string> {
  try {
    const body = await handlers[file]!(event)
    return Buffer.isBuffer(body) ? body.toString() : JSON.stringify(body) ?? ''
  }
  catch (error) {
    const { statusCode } = error as { statusCode?: number }
    if (statusCode && statusCode >= 400 && statusCode < 500)
      return 'refused'
    throw error
  }
}

describe('a space that does not publish', () => {
  it('has each reading route of the server in one of the two lists', () => {
    const reading = ['api', 'routes'].flatMap(dir => readdirSync(join(SERVER, dir), { recursive: true, encoding: 'utf8' }).map(file => `${dir}/${file}`)).filter(file => file.endsWith('.ts') && !/\.(?:post|put|patch|delete)\.ts$/.test(file))
    expect([...Object.keys(DECK_ROUTES), ...Object.keys(OTHER_ROUTES)].toSorted()).toEqual(reading.toSorted())
  })

  describe.each(Object.entries(DECK_ROUTES))('%s', (file, { request, named }) => {
    it('gives the owner what it reads', async () => {
      const given = await answer(file, owner(request(OPEN)))
      expect(given).not.toBe('refused')
      if (named !== false)
        expect(given).toContain(SECRET)
    })

    it.each(Object.keys(STRANGERS))('gives nothing of a deck to %s', async (who) => {
      for (const slug of DECKS) {
        const given = await answer(file, STRANGERS[who]!(request(slug)))
        expect(given, slug).not.toContain(SECRET)
        if (named === false)
          expect(given, slug).toBe('refused')
      }
    })
  })

  it('opens a deck and its image to the person it is shared with, and no other deck', async () => {
    const file = 'api/presentations/[slug].get.ts'
    const { request } = DECK_ROUTES[file]!
    await expect(answer(file, reader(request(OPEN)))).resolves.toContain(SECRET)
    await expect(answer(file, reader(request('legacy')))).resolves.toBe('refused')
    await expect(answer('routes/media/[...path].ts', reader({ path: `/media/${IMAGE}`, params: { path: IMAGE } }))).resolves.toBe(SECRET)
    const listed = JSON.parse(await answer('api/presentations.get.ts', reader({ path: '/api/presentations' })))
    expect(listed).toMatchObject([{ slug: OPEN, status: 'private' }])
  })

  it.each(Object.entries(DECK_ROUTES))('gives the person a deck is shared with nothing of another: %s', async (file, { request, named }) => {
    for (const slug of DECKS.filter(slug => slug !== OPEN)) {
      const given = await answer(file, reader(request(slug)))
      expect(given, slug).not.toContain(`${SECRET} ${slug}`)
      if (named === false)
        expect(given, slug).toBe('refused')
    }
  })

  it('refuses the right password of a deck, by its slug and by its alias', async () => {
    for (const make of Object.values(STRANGERS)) {
      const event = make({ method: 'POST', path: '/api/presentations/locked/unlock', params: { slug: 'locked', alias: 'locked-alias' }, body: { password: PASSWORD } })
      await expect(answer('api/presentations/[slug]/unlock.post.ts', event)).resolves.toBe('refused')
      await expect(answer('api/p/[alias]/unlock.post.ts', event)).resolves.toBe('refused')
      expect(Object.keys(event.setCookies ?? {})).not.toContain(accessCookieName('locked'))
    }
  })

  it('keeps the bundle of a frozen deck to the people with a right', async () => {
    const request = { path: '/frozen/bundled/index.html', params: { path: 'bundled/index.html' } }
    await expect(answer('routes/frozen/[...path].ts', owner(request))).resolves.toContain(SECRET)
    for (const make of Object.values(STRANGERS))
      await expect(answer('routes/frozen/[...path].ts', make(request))).resolves.toBe('refused')
  })

  it('opens the same decks to the same people in a space that publishes', async () => {
    await testRows().update('spaces' as any, { publishes: true }, { id: 1 })
    const file = 'api/presentations/[slug].get.ts'
    const { request } = DECK_ROUTES[file]!
    for (const [who, make] of Object.entries(STRANGERS))
      await expect(answer(file, make(request(OPEN))), who).resolves.toContain(SECRET)
    await expect(answer(file, anon(request('legacy')))).resolves.toContain(SECRET)
    await expect(answer(file, STRANGERS['a visitor with the cookie of the password']!(request('locked')))).resolves.toContain(SECRET)
  })

  it('keeps the rows as they are', async () => {
    await expect(useStores().deckMeta.get(OPEN)).resolves.toMatchObject({ status: 'public' })
    await expect(useDeckMeta().get(OPEN)).resolves.toMatchObject({ status: 'private' })
  })

  it('says private of a deck of the trash, of a deck just changed and of a draft whose text says public', async () => {
    await expect(useDeckMeta().listTrashed()).resolves.toMatchObject([{ slug: 'trashed', status: 'private' }])
    await expect(useDeckMeta().update('locked', { title: 'Locked' })).resolves.toMatchObject({ status: 'private', accessPasswordHash: undefined })
    const draft = await answer('api/presentations/[slug].get.ts', owner({ path: '/api/presentations/legacy', params: { slug: 'legacy' }, query: { draft: '' } }))
    expect(JSON.parse(draft)).toMatchObject({ status: 'private' })
  })
})
