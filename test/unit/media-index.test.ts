import { beforeEach, describe, expect, it } from 'vitest'
import { ADAPTERS, seedDeck, useAdapter } from './helpers/adapters'

describe.each(ADAPTERS)('media index ($name)', (adapter) => {
  const db = useAdapter(adapter)
  const index = () => db.stores.mediaIndex

  beforeEach(async () => {
    for (const slug of ['uploaded', 'citing', 'other'])
      await seedDeck(db.rows, slug)
  })

  it('answers the deck an image was uploaded to, whoever cites it after', async () => {
    await index().record('uploaded', ['11111111111111111111111111111111.png'])
    await index().recordFromMarkdown('citing', '# C\n\n![](/media/11111111111111111111111111111111.png)')
    expect(await index().decksFor('11111111111111111111111111111111.png')).toEqual(['uploaded'])
    expect((await db.rows.select('deckMedia', { mediaName: '11111111111111111111111111111111.png' })).map(row => [row.deckSlug, row.origin]).sort())
      .toEqual([['citing', false], ['uploaded', true]])
  })

  it('makes a deck that cited the image first its origin once the upload is recorded', async () => {
    await index().recordFromMarkdown('uploaded', '![](/media/11111111111111111111111111111111.png)')
    await index().record('uploaded', ['11111111111111111111111111111111.png'])
    expect(await db.rows.select('deckMedia', { mediaName: '11111111111111111111111111111111.png' })).toMatchObject([{ deckSlug: 'uploaded', origin: true }])
  })

  it('records every image the markdown references, once each', async () => {
    await index().recordFromMarkdown('citing', '![](/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png)\n\n![](/media/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp)\n\n![](/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png)')
    await index().recordFromMarkdown('citing', '![](/media/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png)')
    expect((await db.rows.select('deckMedia', { deckSlug: 'citing' })).map(row => row.mediaName).sort()).toEqual(['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.webp'])
    await index().recordFromMarkdown('other', '# No image')
    expect(await db.rows.select('deckMedia', { deckSlug: 'other' })).toEqual([])
  })

  it('falls back on every citing deck when no upload was recorded', async () => {
    await index().recordFromMarkdown('citing', '![](/media/22222222222222222222222222222222.png)')
    await index().recordFromMarkdown('other', '![](/media/22222222222222222222222222222222.png)')
    expect((await index().decksFor('22222222222222222222222222222222.png')).sort()).toEqual(['citing', 'other'])
    expect(await index().decksFor('33333333333333333333333333333333.png')).toEqual([])
  })
})
