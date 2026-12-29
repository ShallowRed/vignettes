import type { ReadingRequest } from '../../layers/studio/server/utils/reading-queue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerTo } from '../../layers/studio/server/reading/answer'
import { listVisiblePresentations } from '../../layers/studio/server/utils/catalog'
import { deckOutlines, keepOutlines } from '../../layers/studio/server/utils/deck-outlines'
import { readInProcess } from '../../layers/studio/server/utils/deck-reading'
import { withPreviewImage } from '../../layers/studio/server/utils/frozen-preview'
import { useDbContent } from '../../layers/studio/server/utils/sources'
import { anon, setupServerDb, stubH3Globals } from './helpers/server-db'

stubH3Globals()
setupServerDb()
vi.stubGlobal('getOgImageUrl', () => '/_og/image.png')

const RAW = (title: string) => `---\ntitle: ${title}\nstatus: public\n---\n\n# ${title}\n\n## Suite\n`
const publish = (slug: string, title: string) => useDbContent().writer.save({ slug, raw: RAW(title), actor: 'unknown', accessFromText: true })
const cards = async () => (await listVisiblePresentations(anon())).map(({ title, slideCount, preview }) => ({ title, slideCount, heading: preview?.title }))
const PAGE = '<html><head></head></html>'

/** Answers the readings once `open` is called. */
function heldReadings() {
  let open = () => {}
  const held = new Promise<void>((resolve) => {
    open = resolve
  })
  readInProcess(async (request: ReadingRequest) => {
    await held
    return answerTo(request)
  })
  return open
}

beforeEach(() => {
  readInProcess(answerTo)
  // The ids of the versions start again with each test.
  keepOutlines(new Set())
})
afterEach(() => vi.restoreAllMocks())

describe('the outlines of the published decks', () => {
  it('lists a deck without its slides while the server reads it, then with them', async () => {
    await publish('a', 'Un')
    const open = heldReadings()
    expect(await cards()).toEqual([{ title: 'Un', slideCount: undefined, heading: undefined }])
    open()
    await vi.waitFor(async () => expect(await cards()).toEqual([{ title: 'Un', slideCount: 1, heading: 'Un' }]))
  })

  it('lists the decks beside one whose text cannot be read', async () => {
    readInProcess(async request => request.raw.includes('Lourd') ? { id: request.id, unreadable: 'nodes', tooHeavy: true } : answerTo(request))
    await publish('b', 'Lourd')
    await publish('c', 'Deux')
    expect(await cards()).toEqual(expect.arrayContaining([
      { title: 'Lourd', slideCount: undefined, heading: undefined },
      { title: 'Deux', slideCount: 1, heading: 'Deux' },
    ]))
  })

  it('serves the page of a frozen deck without its image until the server has read it', async () => {
    await publish('d', 'Figé')
    const open = heldReadings()
    expect(await withPreviewImage(anon(), PAGE, { slug: 'd' })).toBe(PAGE)
    open()
    await vi.waitFor(async () => expect(await withPreviewImage(anon(), PAGE, { slug: 'd' })).toContain('property="og:image"'))
  })

  it('forgets the outlines of the versions another one replaced', async () => {
    const load = async (ids: number[]) => ids.map(id => ({ id, raw: RAW(`Version ${id}`) }))
    await deckOutlines([1, 2], load)
    keepOutlines(new Set([2]))
    const kept = await deckOutlines([], load)
    expect([1, 2].filter(id => kept.get(id))).toEqual([2])
  })

  it('reads a version once', async () => {
    const read = vi.fn(answerTo)
    readInProcess(read)
    const load = async (ids: number[]) => ids.map(id => ({ id, raw: RAW('Trois') }))
    await Promise.all([deckOutlines([9001], load), deckOutlines([9001], load)])
    await deckOutlines([9001], load)
    expect(read).toHaveBeenCalledOnce()
  })
})
