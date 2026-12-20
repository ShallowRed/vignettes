import process from 'node:process'
import { describe, expect, it } from 'vitest'
import { decideMediaAccess } from '../../layers/studio/server/utils/access'
import { writeDraftText } from '../../layers/studio/server/utils/collab'
import { hashAccessPassword, verifyAccessPassword } from '../../layers/studio/server/utils/password'
import { useDeckMeta, useMediaIndex } from '../../layers/studio/server/utils/sources'
import { referencedImages } from '../../layers/studio/shared/storage/media-refs'
import { anon, asUser, seedAccount, setupServerDb, stubH3Globals } from './helpers/server-db'

/** Names of uploaded images, as `mediaName` gives them. */
const UPLOAD = '0123456789abcdef0123456789abcdef.png'
const OTHER = 'fedcba9876543210fedcba9876543210.webp'

stubH3Globals()
setupServerDb()
process.env.NUXT_SESSION_PASSWORD = 'media-test-password-with-32-characters'

const { default: serveMedia } = await import('../../layers/studio/server/routes/media/[...path]')

/** A deck with the given status, carrying one image in its draft. */
async function deckWithImage(slug: string, status: 'public' | 'semi-private' | 'private', image: string, storedHash?: string) {
  await writeDraftText(slug, `# ${slug}\n\n![](/media/${image})`)
  await useDeckMeta().update(slug, { title: slug, status, ...(storedHash ? { accessPasswordHash: storedHash } : {}) })
}

/** A deck with the given status, showing one file of the content directory. */
async function deckWithAsset(slug: string, status: 'public' | 'private', key: string) {
  await writeDraftText(slug, `# ${slug}\n\n![](/${key})`)
  await useDeckMeta().update(slug, { title: slug, status })
}

describe('referencedImages', () => {
  it('collects the images of a document, uploads and content directory alike, deduplicated', () => {
    const markdown = [
      `![](/media/${UPLOAD})`,
      `::Image{src="/media/${OTHER}"}`,
      `![](/media/${UPLOAD})`,
      '![](/images/atlas/carte.svg)',
      '![](/images/atlas/carte.svg)',
      '![](https://example.com/images/remote.png)',
    ].join('\n')
    expect(referencedImages(markdown)).toEqual([UPLOAD, OTHER, 'images/atlas/carte.svg'])
  })

  it('indexes a file under the path the route serves, without its query and decoded', () => {
    const markdown = '![](/images/plan.png?v=2)\n![](/images/mon%20plan.svg#zone)'
    expect(referencedImages(markdown)).toEqual(['images/plan.png', 'images/mon plan.svg'])
  })

  it('leaves the decoration of a theme alone', () => {
    const markdown = '::Slide{background="/backgrounds/as-title.png"}\n\n![](/pictograms/digital/application.svg)'
    expect(referencedImages(markdown)).toEqual([])
  })

  it('leaves out a name an upload never takes', () => {
    expect(referencedImages('![](/media/abc123.png)\n![](/media/0123456789abcdef0123456789abcdef.bmp)')).toEqual([])
  })

  it('finds nothing in a document without an image', () => {
    expect(referencedImages('# Title\n\nSome text.')).toEqual([])
  })
})

describe('the media index', () => {
  it('keys an image to the deck whose draft references it', async () => {
    await deckWithImage('notes', 'private', UPLOAD)
    expect(await useMediaIndex().decksFor(UPLOAD)).toEqual(['notes'])
  })

  it('keeps the key when the image leaves the deck', async () => {
    await deckWithImage('notes', 'private', UPLOAD)
    await writeDraftText('notes', '# notes\n\nNo image any more.')
    expect(await useMediaIndex().decksFor(UPLOAD)).toEqual(['notes'])
  })
})

describe('decideMediaAccess', () => {
  it('serves an image of a public deck to anyone, cacheable', async () => {
    await deckWithImage('public-deck', 'public', UPLOAD)
    expect(await decideMediaAccess(anon(), UPLOAD)).toEqual({ allowed: true, public: true })
  })

  it('refuses an image of a private deck to an anonymous visitor', async () => {
    await deckWithImage('secret', 'private', UPLOAD)
    expect(await decideMediaAccess(anon(), UPLOAD)).toMatchObject({ allowed: false })
  })

  it('refuses an image of a semi-private deck until its password is given', async () => {
    await deckWithImage('locked', 'semi-private', UPLOAD, await hashAccessPassword('open-sesame'))
    expect(await decideMediaAccess(anon(), UPLOAD)).toMatchObject({ allowed: false })
  })

  it('serves it to an owner, privately', async () => {
    await seedAccount(1, 'boss', 'owner')
    await deckWithImage('secret', 'private', UPLOAD)
    expect(await decideMediaAccess(asUser(1, 'boss'), UPLOAD)).toEqual({ allowed: true, public: false })
  })

  it('serves an image a public deck also carries, without letting a shared cache keep it', async () => {
    await deckWithImage('secret', 'private', UPLOAD)
    await deckWithImage('public-deck', 'public', UPLOAD)
    expect(await decideMediaAccess(anon(), UPLOAD)).toEqual({ allowed: true, public: false })
  })

  it('refuses an image no deck references', async () => {
    expect(await decideMediaAccess(anon(), 'unknown.png')).toEqual({ allowed: false, public: false })
  })

  it('refuses a file of the content directory that only a private deck shows', async () => {
    await seedAccount(1, 'boss', 'owner')
    await deckWithAsset('client-work', 'private', 'images/client/plan.svg')
    expect(await decideMediaAccess(anon(), 'images/client/plan.svg')).toMatchObject({ allowed: false })
    expect(await decideMediaAccess(asUser(1, 'boss'), 'images/client/plan.svg')).toMatchObject({ allowed: true })
  })

  it('serves a file of the content directory a public deck shows', async () => {
    await deckWithAsset('vitrine', 'public', 'images/panorama.svg')
    expect(await decideMediaAccess(anon(), 'images/panorama.svg')).toEqual({ allowed: true, public: true })
  })

  it('refuses a file of the content directory no deck shows', async () => {
    expect(await decideMediaAccess(anon(), 'images/client/forgotten.png')).toMatchObject({ allowed: false })
  })

  it('refuses an image once its only deck is trashed', async () => {
    await deckWithImage('secret', 'public', UPLOAD)
    await useDeckMeta().softDelete('secret')
    expect(await decideMediaAccess(anon(), UPLOAD)).toMatchObject({ allowed: false })
  })
})

describe('the /media/** route', () => {
  it('answers 404 rather than naming the deck it belongs to', async () => {
    await deckWithImage('secret', 'private', UPLOAD)
    await expect(serveMedia(anon({ params: { path: UPLOAD } }))).rejects.toMatchObject({ statusCode: 404 })
  })

  it('answers 404 on an image no deck references', async () => {
    await expect(serveMedia(anon({ params: { path: UPLOAD } }))).rejects.toMatchObject({ statusCode: 404 })
  })

  it('answers 404 on a path that climbs out of the directory', async () => {
    await expect(serveMedia(anon({ params: { path: '..%2F.data%2Fslides.db' } }))).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('verifyAccessPassword', () => {
  it('denies a stored value that is not a salt and a scrypt output', async () => {
    // `timingSafeEqual` raises on buffers of different lengths, which answered
    // 500 for the deck and for its images.
    await expect(verifyAccessPassword('open-sesame', 'open-sesame')).resolves.toBe(false)
    await expect(verifyAccessPassword('open-sesame', '')).resolves.toBe(false)
    const stored = await hashAccessPassword('open-sesame')
    await expect(verifyAccessPassword('open-sesame', stored)).resolves.toBe(true)
    await expect(verifyAccessPassword('wrong', stored)).resolves.toBe(false)
  })

  it('denies a hash whose parameters the application does not write', async () => {
    const stored = await hashAccessPassword('open-sesame')
    await expect(verifyAccessPassword('open-sesame', stored.replace('scrypt$14$8$5$', 'scrypt$30$8$5$'))).resolves.toBe(false)
  })
})
