import { Buffer } from 'node:buffer'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { gateDeckAccess, unlockDeck } from '../../layers/studio/server/utils/access'
import { accessCookieName } from '../../layers/studio/server/utils/access-pass'
import { contentTokenActor } from '../../layers/studio/server/utils/content-token'
import { freezeDeck } from '../../layers/studio/server/utils/deck-lifecycle'
import { deckOutlines, keepOutlines } from '../../layers/studio/server/utils/deck-outlines'
import { readMedia, storeMedia } from '../../layers/studio/server/utils/media-store'
import { hashAccessPassword } from '../../layers/studio/server/utils/password'
import { resetRateLimits } from '../../layers/studio/server/utils/rate-limit'
import { securityLog } from '../../layers/studio/server/utils/security-log'
import { useDbContent, useMediaIndex } from '../../layers/studio/server/utils/sources'
import { currentSpace, withSpace } from '../../layers/studio/server/utils/space'
import { anon, bearer, setupServerDb, stubH3Globals } from './helpers/server-db'

// What the server keeps out of the database, on a deck of the same slug in the
// first space, where each test runs, and in a second one.
stubH3Globals()
setupServerDb()
// The SQLite database holds the first space alone, so the images of the second one are not counted.
vi.mock('../../layers/studio/server/utils/sources', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../layers/studio/server/utils/sources')>()
  return { ...original, useMediaIndex: () => currentSpace() === 1 ? original.useMediaIndex() : { reserve: async () => {} } }
})
process.env.NUXT_SESSION_PASSWORD = 'second-space-password-with-32-characters'

const { default: serveImage } = await import('../../layers/studio/server/routes/images/[...path]')
const { default: reloadThemes } = await import('../../layers/studio/server/api/admin/themes/reload.post')
const { default: recetteStatus } = await import('../../layers/studio/server/api/recette/status.get')
const { default: openAs } = await import('../../layers/studio/server/routes/auth/recette')
const { default: serveFrozen } = await import('../../layers/studio/server/routes/frozen/[...path]')

const cwd = process.cwd()
const workdir = mkdtempSync(join(tmpdir(), 'second-space-'))
beforeAll(() => process.chdir(workdir))
beforeEach(resetRateLimits)
afterAll(() => {
  process.chdir(cwd)
  rmSync(workdir, { recursive: true, force: true })
})

const inSecond = <T>(work: () => T) => withSpace(2, work)

describe('an uploaded image', () => {
  it('has one file per space, and the first space keeps the names it had', async () => {
    await storeMedia('a.png', Buffer.from('first'), 'image/png')
    await expect(inSecond(() => readMedia('a.png'))).resolves.toBeUndefined()
    await inSecond(() => storeMedia('a.png', Buffer.from('second'), 'image/png'))

    expect(String((await readMedia('a.png'))?.body)).toBe('first')
    expect(String((await inSecond(() => readMedia('a.png')))?.body)).toBe('second')
  })

  it('has one object of the bucket per space, written and read under one key', async () => {
    const objects = new Map<string, Buffer>()
    const send = vi.spyOn(S3Client.prototype, 'send').mockImplementation(async (command: any) => {
      if (command instanceof PutObjectCommand)
        return void objects.set(command.input.Key!, command.input.Body as Buffer)
      const body = objects.get(command.input.Key)
      if (!body)
        throw command.input.Key!.endsWith('down.png') ? new Error('unavailable') : Object.assign(new Error('missing'), { name: 'NoSuchKey' })
      return { Body: { transformToByteArray: async () => body }, ContentType: 'image/png' }
    })
    for (const [name, value] of Object.entries({ NUXT_FROZEN_S3_BUCKET: 'b', NUXT_FROZEN_S3_ACCESS_KEY_ID: 'k', NUXT_FROZEN_S3_SECRET_ACCESS_KEY: 's' }))
      vi.stubEnv(name, value)
    try {
      await storeMedia('a.png', Buffer.from('first'), 'image/png')
      await expect(inSecond(() => readMedia('a.png'))).resolves.toBeUndefined()
      await expect(readMedia('down.png')).rejects.toThrow('unavailable')
      await inSecond(() => storeMedia('a.png', Buffer.from('second'), 'image/png'))
      expect(String((await inSecond(() => readMedia('a.png')))?.body)).toBe('second')
      expect([...objects.keys()]).toEqual(['media/a.png', 'spaces/2/media/a.png'])
    }
    finally {
      send.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})

describe('the password of a deck', () => {
  it('opens the deck of its space alone, and counts its attempts apart', async () => {
    const gate = { slug: 'talk', status: 'semi-private' as const, storedHash: await hashAccessPassword('open-sesame') }
    const typing = (password: string) => anon({ body: { password } })
    const event = typing('open-sesame')
    await unlockDeck(event, gate)
    const visitor = () => anon({ cookies: event.setCookies })
    await expect(gateDeckAccess(visitor(), gate)).resolves.toBeUndefined()
    await expect(inSecond(() => gateDeckAccess(visitor(), gate))).rejects.toMatchObject({ statusCode: 401 })
    // The signature refuses the value under the name the other space reads.
    const renamed = { access_2_talk: event.setCookies.access_1_talk }
    await expect(inSecond(() => gateDeckAccess(anon({ cookies: renamed }), gate))).rejects.toMatchObject({ statusCode: 401 })

    for (let attempt = 0; attempt < 10; attempt++)
      await unlockDeck(typing('wrong'), gate).catch(() => {})
    await expect(unlockDeck(typing('open-sesame'), gate)).rejects.toMatchObject({ statusCode: 429 })
    await expect(inSecond(() => unlockDeck(typing('open-sesame'), gate))).resolves.toEqual({ unlocked: true })
  })
})

describe('the unlock cookie in production', () => {
  it('is kept to the host that set it', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(accessCookieName('talk')).toBe('__Host-access_1_talk')
    vi.unstubAllEnvs()
  })
})

describe('the frozen bundles, named without their space', () => {
  it('are closed to a deck of the second space, to freeze as to read', async () => {
    await expect(inSecond(() => freezeDeck(anon(), { id: 1, login: 'ann', role: 'owner' }, 'talk', {}))).rejects.toMatchObject({ statusCode: 409 })
    await expect(inSecond(() => serveFrozen(anon({ params: { path: 'talk/' } })))).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('what the instance has once', () => {
  // The database of these tests holds one space: the actor is given to the request.
  const owner = (fields = {}) => anon({ context: { actor: { id: 1, login: 'ann', role: 'owner' } }, ...fields })

  it('is closed to the owner of a second space: the images of the content directory, the themes and the acceptance kit', async () => {
    vi.stubEnv('NUXT_RECETTE_ENABLED', '1')
    const file = join(workdir, 'presentations', 'assets', 'images')
    mkdirSync(file, { recursive: true })
    writeFileSync(join(file, 'plan.svg'), '<svg/>')
    await useDbContent().writer.save({ slug: 'talk', raw: '---\nstatus: public\n---\n\n![Plan](/images/plan.svg)', actor: 'unknown', accessFromText: true })
    await useMediaIndex().record('talk', ['images/plan.svg'])
    const image = () => owner({ params: { path: 'plan.svg' } })
    await expect(Promise.resolve(serveImage(image())).then(String)).resolves.toBe('<svg/>')
    await expect(recetteStatus(owner())).resolves.toMatchObject({ owner: 'ann' })

    for (const [name, work] of Object.entries({
      image: async () => serveImage(image()),
      themes: async () => reloadThemes(owner()),
      kit: async () => recetteStatus(owner()),
      persona: async () => openAs(owner({ method: 'POST', body: { as: 'me' } })),
    }))
      await expect(inSecond(work), name).rejects.toMatchObject({ statusCode: 404 })
    vi.unstubAllEnvs()
  })

  it('leaves the content token without effect in a second space', () => {
    vi.stubEnv('NUXT_CONTENT_TOKEN', 'secret-token')
    const script = bearer('secret-token')
    expect(contentTokenActor(script)).toMatchObject({ role: 'editor' })
    expect(inSecond(() => contentTokenActor(script))).toBeNull()
    vi.unstubAllEnvs()
  })
})

describe('the outlines of the published versions', () => {
  it('are forgotten by their own space alone', async () => {
    const load = vi.fn(async (ids: number[]) => ids.map(id => ({ id, raw: '# Talk' })))
    await deckOutlines([901], load)
    await inSecond(() => deckOutlines([902], load))
    inSecond(() => keepOutlines(new Set([902])))
    keepOutlines(new Set([901]))
    await deckOutlines([901, 902], load)
    expect(load).toHaveBeenCalledTimes(2)
  })
})

describe('a line of the security log', () => {
  it('names the space, but the first', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    for (const space of [1, 2])
      securityLog(anon({ context: { space } }), 'deck-password-lockout', { deck: 'talk' })
    expect(info.mock.calls.map(([line]) => line)).toEqual([
      '[security] deck-password-lockout deck=talk by anonymous from 127.0.0.1',
      '[security] deck-password-lockout deck=talk in space 2 by anonymous from 127.0.0.1',
    ])
    info.mockRestore()
  })
})
