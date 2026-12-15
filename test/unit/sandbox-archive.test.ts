import type { NextDeck, ReplaceProblem } from '../../site/app/composables/useSandboxMedia.ts'
import { Buffer } from 'node:buffer'
import { readDeckArchive, writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries, MAX_ARCHIVE_BYTES, MAX_DECK_LENGTH } from '@vignettes/core/deck'
import { mediaName } from '@vignettes/core/media'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { isDeckFile, useSandboxArchive } from '../../site/app/composables/useSandboxArchive.ts'
import { shortName } from '../../site/app/utils/short-name.ts'

// What the browser is given to save.
const saved = vi.hoisted(() => ({ files: [] as { name: string, blob: Blob }[] }))
vi.mock('@vignettes/nuxt/save-file', () => ({ saveFile: (name: string, blob: Blob) => saved.files.push({ name, blob }) }))

// Whether the page reaches the module that reads and writes an archive.
const archive = vi.hoisted(() => ({ reached: true }))
vi.mock('@vignettes/archive', async (original) => {
  const module = await original<typeof import('@vignettes/archive')>()
  return { ...module, readDeckArchive: (...args: Parameters<typeof module.readDeckArchive>) => module.readDeckArchive(...args), get then() {
    return archive.reached ? undefined : (_: unknown, reject: (error: Error) => void) => reject(new TypeError('Failed to fetch dynamically imported module'))
  } }
})

const ORIGIN = { instance: 'https://slides.example', slug: 'bilan-2026', published: 'a'.repeat(64) }

let kept: Map<string, Blob>
beforeEach(() => {
  kept = new Map()
  archive.reached = true
  saved.files = []
})
afterEach(() => vi.restoreAllMocks())

async function image(seed: number, bytes = 16) {
  const data = Buffer.alloc(bytes)
  data.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
  data.writeUInt32BE(seed, 10)
  return { data: new Uint8Array(data), name: await mediaName(data, 'image/png') }
}

/** A page on a deck, whose images are those of `kept`. `refusal` is what keeps another deck from taking its place. */
function openPage(raw: string, { origin, refusal }: { origin?: typeof ORIGIN, refusal?: ReplaceProblem } = {}) {
  const page = { text: ref(raw), origin }
  const files = useSandboxArchive({
    untitled: 'presentation',
    deck: {
      text: computed(() => page.text.value),
      origin: () => page.origin,
      replace: (value, from) => {
        page.text.value = value
        page.origin = from as typeof ORIGIN
        return true
      },
    },
    media: {
      read: async names => new Map([...kept].filter(([name]) => names.has(name))),
      holds: name => kept.has(name),
      replaceWith: async (next: NextDeck, replace) => {
        if (refusal)
          return refusal
        next.images.forEach(({ name, data, type }) => kept.set(name, new Blob([data as Uint8Array<ArrayBuffer>], { type })))
        replace()
      },
    },
  })
  return { page, ...files }
}

const savedBytes = async () => new Uint8Array(await saved.files.at(-1)!.blob.arrayBuffer())
const fileOf = (name: string, ...parts: BlobPart[]) => new File(parts, name)

describe('the download of the deck of the sandbox', () => {
  it('gives the text as it is, under the slug of its title, when it has no image', async () => {
    const raw = '---\r\ntitle: "L\'été à Brest"\r\n---\r\n\r\n# É\r\n'
    for (const [text, name] of [
      [raw, 'lete-a-brest.md'],
      ['# Sans titre\n', 'presentation.md'],
      ['---\ntitle: "報告"\n---\n', 'presentation.md'],
      ['---\ntitle: 2026\n---\n', '2026.md'],
      [`---\ntitle: ${'long '.repeat(60)}\n---\n`, expect.stringMatching(/^.{83}$/)],
      ['---\ntitle: "\n', 'presentation.md'],
      ['---\ntitle: { toString: 1 }\n---\n', 'presentation.md'],
      ['', 'presentation.md'],
    ] as const)
      expect(await openPage(text).download(), text).toEqual({ name, left: [], unlinked: false, tooLong: false })
    expect(await saved.files[0]!.blob.text()).toBe(raw)
  })

  it('gives the archive of a text and its images, which an opening puts back with its origin', async () => {
    const { data, name } = await image(1)
    kept.set(name, new Blob([data as Uint8Array<ArrayBuffer>]))
    const raw = `# Un\n\n![](/media/${name})\n`
    const { download, open, page } = openPage(raw, { origin: ORIGIN })
    expect(await download()).toEqual({ name: 'bilan-2026.zip', left: [], unlinked: false, tooLong: false })
    const bytes = await savedBytes()
    expect(await readDeckArchive(bytes)).toMatchObject({ slug: 'bilan-2026', description: { origin: ORIGIN }, entries: [{ path: `media/${name}` }] })
    kept.clear()
    Object.assign(page, { origin: undefined })
    page.text.value = '# Autre\n'
    expect(await open(fileOf('bilan.zip', bytes as Uint8Array<ArrayBuffer>))).toEqual({ missing: [] })
    expect([page.text.value, page.origin, [...kept.keys()]]).toEqual([raw, ORIGIN, [name]])
  })

  it('gives an archive to a deck without image that has an origin', async () => {
    await openPage('# Un\n', { origin: ORIGIN }).download()
    expect(await readDeckArchive(await savedBytes())).toMatchObject({ text: '# Un\n', description: { origin: ORIGIN }, entries: [] })
  })

  it('names the images that the browser lost, and gives the text alone when it has none', async () => {
    const [first, second] = [await image(1), await image(2)]
    const raw = `![](/media/${first.name})\n\n![](/media/${second.name})\n\n![](/media/${second.name})\n`
    const { download } = openPage(raw)
    expect(await download()).toMatchObject({ name: 'presentation.md', left: [`/media/${first.name}`, `/media/${second.name}`] })
    kept.set(first.name, new Blob([first.data as Uint8Array<ArrayBuffer>]))
    // Bytes that the name does not match.
    kept.set(second.name, new Blob(['x']))
    expect(await download()).toMatchObject({ name: 'presentation.zip', left: [`/media/${second.name}`] })
    expect(await readDeckArchive(await savedBytes())).toMatchObject({ text: raw.replace('/media/', 'media/') })
  })

  it('names an image that the archive leaves out because the text cites a part of it', async () => {
    const { data, name } = await image(1)
    kept.set(name, new Blob([data as Uint8Array<ArrayBuffer>]))
    expect(await openPage(`![](/media/${name}#star)\n`).download()).toMatchObject({ name: 'presentation.md', left: [`/media/${name}`] })
  })

  it('gives the text alone when the page does not reach what writes an archive, and says what the file lacks', async () => {
    const { data, name } = await image(1)
    kept.set(name, new Blob([data as Uint8Array<ArrayBuffer>]))
    archive.reached = false
    expect(await openPage(`![](/media/${name})\n`, { origin: ORIGIN }).download()).toEqual({ name: 'bilan-2026.md', left: [`/media/${name}`], unlinked: true, tooLong: false })
  })

  it('gives the text alone past the bounds of an archive, and says when no reader takes its length', async () => {
    const raw = Array.from({ length: 301 }, (_, i) => `![](/media/${i.toString(16).padStart(32, '0')}.png)`).join('\n\n')
    const result = await openPage(raw).download()
    expect([result.name, result.left.length]).toEqual(['presentation.md', 301])
    expect((await openPage('x'.repeat(MAX_DECK_LENGTH + 1)).download()).tooLong).toBe(true)
  })
})

describe('a file the sandbox opens', () => {
  it('has one of three extensions, in any case', () => {
    expect(['a.md', 'a.MARKDOWN', 'a.b.Zip', 'a.txt', 'md', 'a.md.docx'].map(name => isDeckFile({ name }))).toEqual([true, true, true, false, false, false])
  })

  it('replaces the deck and takes its origin away, the images of a .md being named', async () => {
    const { name } = await image(1)
    kept.set(name, new Blob(['x']))
    const { open, page } = openPage('# Un\n', { origin: ORIGIN })
    const lost = `/media/${'0'.repeat(32)}.png`
    const raw = `# Deux\n\n![](/media/${name})\n\n![](${lost})\n\n![](photos/plage.jpg)\n\n![](../secret.png)\n\n![](/images/placeholder.svg)\n\n![](https://example.com/a.png)\n`
    expect(await open(fileOf('deux.md', raw))).toEqual({ missing: [lost, 'photos/plage.jpg', '../secret.png'] })
    expect([page.text.value, page.origin]).toEqual([raw, undefined])
  })

  it('opens without its byte order mark, which would hide its front matter', async () => {
    const { open, page } = openPage('# Un\n')
    const raw = '---\ntitle: "Deux"\n---\n'
    const archive = writeDeckArchive(deckArchiveEntries({ slug: 'deux', raw: `\uFEFF${raw}`, images: [] })) as Uint8Array<ArrayBuffer>
    for (const file of [fileOf('deux.md', `\uFEFF${raw}`), fileOf('deux.zip', archive)]) {
      page.text.value = '# Un\n'
      await open(file)
      expect(page.text.value, file.name).toBe(raw)
    }
  })

  it('keeps an image that the front matter alone cites, after a byte order mark', async () => {
    const { data, name } = await image(1)
    const raw = `---\ntitle: "Deux"\nbackgrounds:\n  default: /media/${name}\n---\n`
    const entries = deckArchiveEntries({ slug: 'deux', raw, images: [{ name, data }] })
    const marked = entries.map(entry => entry.path === 'deux.md' ? { ...entry, data: new Uint8Array([0xEF, 0xBB, 0xBF, ...entry.data]) } : entry)
    const { open, page } = openPage('# Un\n')
    expect(await open(fileOf('deux.zip', writeDeckArchive(marked) as Uint8Array<ArrayBuffer>))).toEqual({ missing: [] })
    expect([page.text.value, [...kept.keys()]]).toEqual([raw, [name]])
  })

  it('is an archive that the page cannot read while it does not reach what reads one', async () => {
    archive.reached = false
    expect(await openPage('# Un\n').open(fileOf('deux.zip', 'x'))).toEqual({ problem: 'archive-reader' })
  })

  it('names the images of an archive that are none, or that it lacks', async () => {
    const data = new TextEncoder().encode('Des notes')
    const name = await mediaName(data, 'image/png')
    const entries = [...deckArchiveEntries({ slug: 'un', raw: `![](media/${name})\n\n![](media/absente.png)\n`, images: [] }), { path: `media/${name}`, data }]
    expect(await openPage('# Un\n').open(fileOf('un.zip', writeDeckArchive(entries) as Uint8Array<ArrayBuffer>))).toEqual({ missing: [`media/${name}`, 'media/absente.png'] })
  })

  it('leaves the deck as it is when it is refused', async () => {
    const zip = (...entries: [string, string][]) => writeDeckArchive(entries.map(([path, text]) => ({ path, data: new TextEncoder().encode(text) }))) as Uint8Array<ArrayBuffer>
    const { open, page } = openPage('# Un\n', { origin: ORIGIN })
    for (const [file, problem] of [
      [fileOf('notes.txt', '# Deux'), 'file-type'],
      [fileOf('vide.md'), 'deck-empty'],
      [fileOf('blancs.md', ' \n'), 'deck-empty'],
      [fileOf('latin1.md', new Uint8Array([0x23, 0x20, 0xE9])), 'deck-not-utf8'],
      [fileOf('utf16.md', new Uint8Array([0xFF, 0xFE, 0x23, 0x00])), 'deck-not-utf8'],
      [fileOf('long.md', 'x'.repeat(MAX_DECK_LENGTH + 1)), 'deck-too-long'],
      [fileOf('enorme.md', new Uint8Array(4 * MAX_DECK_LENGTH + 1)), 'deck-too-long'],
      [fileOf('faux.zip', 'Des notes'), 'archive-unreadable'],
      [fileOf('tronquee.zip', zip(['un.md', '# Deux'], ['vignettes.json', '{"format":1}']).slice(0, 40)), 'archive-unreadable'],
      [fileOf('chemin.zip', zip(['../un.md', '# Deux'])), 'unsafe-name'],
      [fileOf('bombe.zip', zip(['un.md', '\n'.repeat(30 * 2 ** 20)])), 'entry-too-large'],
      [fileOf('long.zip', zip(['un.md', 'x'.repeat(MAX_DECK_LENGTH + 1)], ['vignettes.json', '{"format":1}'])), 'deck-too-long'],
      [Object.defineProperty(fileOf('lourd.zip'), 'size', { value: MAX_ARCHIVE_BYTES + 1 }), 'archive-too-large'],
      [Object.assign(fileOf('parti.md', '# Deux'), { arrayBuffer: async () => { throw new DOMException('gone', 'NotFoundError') } }), 'file-unreadable'],
    ] as const)
      expect(await open(file), file.name).toMatchObject({ problem })
    expect([page.text.value, page.origin, kept.size]).toEqual(['# Un\n', ORIGIN, 0])
  })

  it('says why the browser or another tab keeps the deck in place', async () => {
    expect(await openPage('# Un\n', { refusal: { problem: 'storage' } }).open(fileOf('deux.md', '# Deux'))).toEqual({ problem: 'storage' })
  })
})

it('a message writes a long name by its two ends, without the characters that turn a text around', () => {
  expect(shortName('bilan‮.zip\n')).toBe('bilan.zip')
  expect(shortName(`${'a'.repeat(500)}-fin.zip`)).toMatch(/^a{39}….{12}-fin\.zip$/)
})
