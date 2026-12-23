import { Buffer } from 'node:buffer'
import { writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries, MAX_ARCHIVE_IMAGES } from '@vignettes/core/deck'
import { MAX_MEDIA_BYTES, mediaName } from '@vignettes/core/media'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { ARCHIVE_HEADERS_BYTES, useSandboxMedia } from '../../site/app/composables/useSandboxMedia.ts'

// The store of the images, as a browser keeps it: `full` refuses the writes, `room` those past a number of images, `blocked` everything.
const store = vi.hoisted(() => ({ kept: new Map<string, Blob>(), full: false, room: Infinity, blocked: false, answers: Promise.resolve() }))
vi.mock('../../site/app/utils/sandbox-media-store.ts', () => {
  const open = async () => {
    if (store.blocked)
      throw new DOMException('blocked', 'SecurityError')
  }
  return {
    readSandboxMedia: async (wanted: (name: string) => boolean) => {
      await open()
      await store.answers
      return { names: new Set(store.kept.keys()), images: new Map([...store.kept].filter(([name]) => wanted(name))) }
    },
    writeSandboxMedia: async (images: ReadonlyMap<string, Blob>) => {
      await open()
      if (store.full || new Set([...store.kept.keys(), ...images.keys()]).size > store.room)
        throw new DOMException('full', 'QuotaExceededError')
      images.forEach((image, name) => store.kept.set(name, image))
    },
    deleteSandboxMedia: async (drop: (names: readonly string[]) => readonly string[]) => {
      await open()
      const dropped = drop([...store.kept.keys()])
      dropped.forEach(name => store.kept.delete(name))
      return dropped
    },
  }
})

let stored: Map<string, string>
let decodes: boolean
let persist: ReturnType<typeof vi.fn>
let revoked: string[]

beforeEach(() => {
  Object.assign(store, { full: false, room: Infinity, blocked: false, answers: Promise.resolve() })
  store.kept.clear()
  stored = new Map()
  decodes = true
  persist = vi.fn(async () => true)
  revoked = []
  let addresses = 0
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) })
  vi.stubGlobal('navigator', { storage: { persisted: async () => false, persist } })
  vi.stubGlobal('createImageBitmap', async () => {
    if (!decodes)
      throw new DOMException('undecodable', 'InvalidStateError')
    return { close: () => {} }
  })
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++addresses}`)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(address => void revoked.push(address))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A PNG of `bytes` bytes, whose content `seed` makes unique. */
function png(seed: number, bytes = 16) {
  const data = Buffer.alloc(bytes)
  data.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  data.writeUInt32BE(seed, 10)
  return new File([data], `image-${seed}.png`, { type: 'image/png' })
}

/** The images of a page whose deck cites each one it keeps, as the editor inserts it. */
function openPage() {
  const deck = { text: '# Deck\n', writing: true }
  const scope = effectScope()
  const media = scope.run(() => useSandboxMedia({ pictograms: ['map/map'], text: () => deck.text, writing: () => deck.writing }))!
  const add = async (file: File) => {
    const src = await media.keep(file)
    deck.text += `\n::Image{src="${src}" alt=""}\n::\n`
    return src
  }
  return { deck, media, add, close: () => scope.stop() }
}
const names = () => [...store.kept.keys()]
const nameOf = (src: string) => src.replace('/media/', '')

describe('the images of the sandbox', () => {
  it('asks the site for none by a name that the person wrote, and leaves every other source to its own address', () => {
    const { imageUrl } = openPage().media
    for (const src of ['vacances.png', '../photos/vacances.png?v=2', '/images/vacances.png', '/vacances.png', '/pictograms/map/vacances.svg', '/pictograms/map/map', 'https:vacances.png', `/media/${'0'.repeat(32)}.png`])
      expect(imageUrl(src)).toBe(`blob:absent/${src}`)
    for (const src of ['https://images.example/vacances.png', '//images.example/vacances.png', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', '/images/placeholder.svg', '/pictograms/map/map.svg', '/pictograms/map/map.svg#artwork-major', ''])
      expect(imageUrl(src), src).toBeUndefined()
  })

  it('names those of a text that the browser refuses or does not give in time, and shows one that comes late', async () => {
    const { deck, add, close } = openPage()
    const src = await add(png(1))
    close()
    store.blocked = true
    const refused = openPage().media
    await refused.load()
    expect(refused.missing(deck.text)).toEqual([src])

    vi.useFakeTimers()
    let give = () => {}
    Object.assign(store, { blocked: false, answers: new Promise<void>(resolve => give = resolve) })
    const slow = openPage()
    const loading = slow.media.load()
    await vi.advanceTimersByTimeAsync(4000)
    await loading
    vi.useRealTimers()
    expect([slow.media.missing(deck.text), slow.media.missing('# Deck')]).toEqual([[src], []])
    // An image added meanwhile stays.
    const added = await slow.add(png(2))
    give()
    await vi.waitFor(() => expect(slow.media.missing(deck.text)).toEqual([]))
    expect(slow.media.imageUrl(added)).toMatch(/^blob:\d/)
  })

  it('keeps an image under its media name, which its address answers, with the fragment of the source', async () => {
    const { media, add } = openPage()
    const src = await add(png(1))
    expect(src).toMatch(/^\/media\/[0-9a-f]{32}\.png$/)
    expect(names()).toEqual([nameOf(src)])
    expect(store.kept.get(nameOf(src))!.type).toBe('image/png')
    expect([src, `${src}?v=2`, `${src}#part`].map(media.imageUrl)).toEqual(['blob:1', 'blob:1', 'blob:1#part'])
  })

  it('refuses another type, a weight past the limit, another content and an image the browser cannot draw, and keeps nothing', async () => {
    const { media } = openPage()
    await expect(media.keep(new File(['x'], 'plan.bmp', { type: 'image/bmp' }))).rejects.toMatchObject({ reason: 'type' })
    await expect(media.keep(png(1, MAX_MEDIA_BYTES + 1))).rejects.toMatchObject({ reason: 'size' })
    await expect(media.keep(new File(['plain text'], 'plan.png', { type: 'image/png' }))).rejects.toMatchObject({ reason: 'content' })
    decodes = false
    await expect(media.keep(png(1))).rejects.toMatchObject({ reason: 'content' })
    expect(names()).toEqual([])
    expect(revoked).toEqual(['blob:1'])
  })

  it('refuses an image the browser does not keep, and one whose tab lost the writing meanwhile', async () => {
    const { deck, media } = openPage()
    store.full = true
    await expect(media.keep(png(1))).rejects.toMatchObject({ reason: 'storage' })
    store.full = false
    store.blocked = true
    await media.load()
    await expect(media.keep(png(1))).rejects.toMatchObject({ reason: 'storage' })
    store.blocked = false
    deck.writing = false
    await expect(media.keep(png(1))).rejects.toMatchObject({ reason: 'reader' })
  })

  it('takes the room of the images that the text no longer cites before it refuses one', async () => {
    const { deck, add } = openPage()
    const [first, second] = [await add(png(1)), await add(png(2))]
    store.room = 2
    await expect(add(png(3))).rejects.toMatchObject({ reason: 'storage' })
    expect(names()).toEqual([first, second].map(nameOf))
    deck.text = `![](${second})`
    const third = await add(png(3))
    expect(names()).toEqual([second, third].map(nameOf))
  })

  it('asks the browser once to keep the data of the site, at the first image', async () => {
    const { add } = openPage()
    await add(png(1))
    await add(png(2))
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1))
    const { add: addLater } = openPage()
    await addLater(png(3))
    expect(persist).toHaveBeenCalledTimes(1)
  })

  it('takes the images another tab kept, and forgets those it deleted', async () => {
    const { media } = openPage()
    const other = openPage()
    const [first, second] = [await other.add(png(1)), await other.add(png(2))]
    expect(media.follow('# Deck\n')).toBeUndefined()
    await media.follow(other.deck.text)
    expect(media.follow(other.deck.text)).toBeUndefined()
    for (const src of [first, second])
      expect(media.imageUrl(src)).toMatch(/^blob:\d+$/)
    store.kept.delete(nameOf(first))
    await media.load()
    expect([first, second].map(media.imageUrl)).toEqual([`blob:absent/${first}`, expect.stringMatching(/^blob:\d+$/)])
  })
})

describe('the bounds of the images of the sandbox', () => {
  it('count the number of images the text cites, the new one included', async () => {
    const { deck, media, add } = openPage()
    for (let i = 0; i < MAX_ARCHIVE_IMAGES; i++)
      await add(png(i))
    await expect(media.keep(png(999))).rejects.toMatchObject({ reason: 'too-many-images' })
    // An image the text cites already adds none.
    await media.keep(png(0))
    // An image taken out of the text leaves its room to the new one, and is deleted then.
    const [, removed] = /src="\/media\/(\S+)"/.exec(deck.text)!
    deck.text = deck.text.replace(/::Image\{src="[^"]*" alt=""\}\n::\n/, '')
    expect(names()).toContain(removed)
    await add(png(999))
    expect(names()).not.toContain(removed)
    expect(names()).toHaveLength(MAX_ARCHIVE_IMAGES)
  })

  it('count the weight of the text and of the archive with that of the images', async () => {
    const { deck, media, add } = openPage()
    for (let i = 0; i < 9; i++)
      await add(png(i, MAX_MEDIA_BYTES))
    deck.text += 'x'.repeat(1000)
    await expect(media.keep(png(9, MAX_MEDIA_BYTES))).rejects.toMatchObject({ reason: 'archive-too-large' })
    // The images and the texts fit without the headers of the archive.
    await expect(media.keep(png(9, MAX_MEDIA_BYTES - deck.text.length - 1000))).rejects.toMatchObject({ reason: 'archive-too-large' })
    expect(names()).toHaveLength(9)
    await add(png(9, MAX_MEDIA_BYTES - ARCHIVE_HEADERS_BYTES - deck.text.length - 100))
  })

  it('leave the headers of the largest archive their room', () => {
    const images = Array.from({ length: MAX_ARCHIVE_IMAGES }, (_, i) => ({ name: `${i.toString(16).padStart(32, '0')}.webp`, data: new Uint8Array(1) }))
    const entries = deckArchiveEntries({ slug: 'x'.repeat(100), raw: images.map(({ name }) => `![](/media/${name})\n`).join('\n'), images })
    const sum = entries.filter(({ path }) => path.startsWith('media/')).length
    expect(writeDeckArchive(entries).length - sum).toBeLessThan(ARCHIVE_HEADERS_BYTES)
  })
})

describe('another deck', () => {
  /** The image of an archive, as `deckFromArchive` gives it. */
  async function imageOf(file: File) {
    const data = new Uint8Array(await file.arrayBuffer())
    const name = await mediaName(data, 'image/png')
    return { path: `media/${name}`, name, type: 'image/png' as const, data }
  }
  /** Puts a deck that cites `images` in the place of the one of the page, as `useSandboxDeck` does. */
  function replace({ deck, media }: ReturnType<typeof openPage>, images: Awaited<ReturnType<typeof imageOf>>[], act = () => {}) {
    const text = ['# Next', ...images.map(({ name }) => `![](/media/${name})`)].join('\n\n')
    return media.replaceWith({ text, images }, () => {
      act()
      if (!deck.writing)
        return false
      deck.text = text
      return true
    })
  }

  it('takes the place of the earlier one with its images, whose addresses the page has at once', async () => {
    const page = openPage()
    const first = await page.add(png(1))
    const [second, third] = [await imageOf(png(2)), await imageOf(png(3))]
    let addresses: unknown[] = []
    const refused = await replace(page, [second, third, second], () => {
      addresses = [first, `/media/${second.name}`, `/media/${third.name}`].map(page.media.imageUrl)
    })
    expect([refused, addresses, names()]).toEqual([undefined, ['blob:1', 'blob:2', 'blob:3'], [second.name, third.name]])
    expect(page.media.imageUrl(first)).toBe(`blob:absent/${first}`)
    expect(revoked).toEqual(['blob:1'])
  })

  it('keeps an image of the earlier deck that its text cites', async () => {
    const page = openPage()
    const src = await page.add(png(1))
    await page.media.replaceWith({ text: `![](${src})`, images: [] }, () => {
      page.deck.text = `![](${src})`
      return true
    })
    expect([names(), typeof page.media.imageUrl(src)]).toEqual([[nameOf(src)], 'string'])
  })

  it('leaves out an image the browser cannot draw', async () => {
    const page = openPage()
    decodes = false
    expect(await replace(page, [await imageOf(png(2))])).toBeUndefined()
    expect([page.deck.text.startsWith('# Next'), names(), revoked]).toEqual([true, [], ['blob:1']])
  })

  it('leaves the earlier one whole when the browser refuses its images, or when the tab lost the writing', async () => {
    const page = openPage()
    const first = await page.add(png(1))
    const { text } = page.deck
    const next = [await imageOf(png(2))]
    store.full = true
    expect(await replace(page, next)).toEqual({ problem: 'storage' })
    store.full = false
    expect(await replace(page, next, () => {
      page.deck.writing = false
    })).toEqual({ problem: 'reader' })
    expect(await replace(page, next)).toEqual({ problem: 'reader' })
    expect([page.deck.text, names().includes(nameOf(first)), typeof page.media.imageUrl(first)]).toEqual([text, true, 'string'])
  })

  it('leaves no image behind when the browser refuses its text', async () => {
    const page = openPage()
    const first = await page.add(png(1))
    const image = await imageOf(png(2))
    expect(await page.media.replaceWith({ text: `![](/media/${image.name})`, images: [image] }, () => false)).toEqual({ problem: 'storage' })
    expect(names()).toEqual([nameOf(first)])
  })

  it('counts the images of the earlier deck that its text cites in its bounds', async () => {
    const page = openPage()
    const sources = []
    for (let i = 0; i < 10; i++)
      sources.push(await page.add(png(i, MAX_MEDIA_BYTES - ARCHIVE_HEADERS_BYTES)))
    const image = await imageOf(png(99, MAX_MEDIA_BYTES))
    const text = [...sources, `/media/${image.name}`].map(src => `![](${src})`).join('\n\n')
    expect(await page.media.replaceWith({ text, images: [image] }, () => true)).toEqual({ problem: 'archive-too-large' })
    expect(names()).toHaveLength(10)
  })

  it('deletes no image when another tab takes the writing once the text is replaced', async () => {
    const page = openPage()
    const first = await page.add(png(1))
    await page.media.replaceWith({ text: '# Next\n', images: [] }, () => {
      Object.assign(page.deck, { text: '# Next\n', writing: false })
      return true
    })
    expect(names()).toEqual([nameOf(first)])
  })

  it('keeps the images that the kept text holds', async () => {
    const page = openPage()
    const [first, second] = [await page.add(png(1)), await page.add(png(2))]
    stored.set('vignettes:sandbox:deck', `![](${second})`)
    expect(await replace(page, [])).toBeUndefined()
    expect(names()).toEqual([nameOf(second)])
    expect(page.media.imageUrl(first)).toBe(`blob:absent/${first}`)
  })

  it('waits for the image being kept, which the text does not cite yet', async () => {
    const page = openPage()
    const [src] = await Promise.all([page.add(png(1)), page.media.replaceWith({ text: '# Next\n', images: [] }, () => true), page.add(png(2))])
    expect(page.deck.text).toContain(src)
    expect(names()).toHaveLength(2)
  })
})
