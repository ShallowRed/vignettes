import type { ArchiveEntry, ArchiveEntryKind, ArchiveProblem } from '@vignettes/core/deck'
import { archiveDescription, checkDeckFiles, deckArchiveEntries, deckArchiveLayout, deckFromArchive, isArchiveProblem, MAX_ARCHIVE_IMAGES } from '@vignettes/core/deck'
import { mediaName } from '@vignettes/core/media'
import { describe, expect, it } from 'vitest'

const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])
const OTHER_PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 4, 5, 6])
const DIGEST = 'a'.repeat(64)
const decode = (data: Uint8Array) => new TextDecoder().decode(data)

/** Judges each name in order, then the archive; the first problem, or the kinds and the end. */
function judge(names: readonly string[]): { kinds: ArchiveEntryKind[], end: ReturnType<ReturnType<typeof deckArchiveLayout>['end']> } | ArchiveProblem {
  const layout = deckArchiveLayout()
  const kinds: ArchiveEntryKind[] = []
  for (const name of names) {
    const kind = layout.entry(name)
    if ('problem' in kind)
      return kind
    kinds.push(kind)
  }
  return { kinds, end: layout.end() }
}

describe('the entries of the archive of a deck (deckArchiveEntries)', () => {
  it('writes the deck, the description and the images it cites, sorted, with media/<name> in the text', async () => {
    const png = await mediaName(PNG, 'image/png')
    const other = await mediaName(OTHER_PNG, 'image/png')
    const raw = `# Bilan\n\n![a](/media/${other})\n\n![b](/media/${png})\n\n![c](/media/${png}?v=2)\n`
    const entries = deckArchiveEntries({ slug: 'bilan', raw, images: [{ name: other, data: OTHER_PNG }, { name: png, data: PNG }] })
    expect(entries.map(entry => entry.path)).toEqual(['bilan.md', 'vignettes.json', ...[`media/${other}`, `media/${png}`].sort()])
    expect(decode(entries[0]!.data)).toBe(`# Bilan\n\n![a](media/${other})\n\n![b](media/${png})\n\n![c](/media/${png}?v=2)\n`)
    expect(JSON.parse(decode(entries[1]!.data))).toEqual({ format: 1 })
  })

  it('leaves out an image the text does not cite, and writes the origin it is given', async () => {
    const png = await mediaName(PNG, 'image/png')
    const origin = { instance: 'https://slides.example', slug: 'bilan', published: DIGEST, draft: 'b'.repeat(64) }
    const entries = deckArchiveEntries({ slug: 'bilan', raw: '# Bilan\n', images: [{ name: png, data: PNG }], origin })
    expect(entries.map(entry => entry.path)).toEqual(['bilan.md', 'vignettes.json'])
    expect(JSON.parse(decode(entries[1]!.data))).toEqual({ format: 1, origin })
  })

  it('fixes the layout of version 1 of the format', async () => {
    const png = await mediaName(PNG, 'image/png')
    const entries = deckArchiveEntries({ slug: 'bilan', raw: `![a](/media/${png})\n`, images: [{ name: png, data: PNG }] })
    expect(entries.map(({ path, data }) => [path, path.startsWith('media/') ? data.length : decode(data)])).toMatchInlineSnapshot(`
      [
        [
          "bilan.md",
          "![a](media/7f47b756761a46e6d4a4d96f0d8a4448.png)
      ",
        ],
        [
          "vignettes.json",
          "{
        "format": 1
      }
      ",
        ],
        [
          "media/7f47b756761a46e6d4a4d96f0d8a4448.png",
          11,
        ],
      ]
    `)
  })
})

describe('the description of an archive (archiveDescription)', () => {
  it('reads format 1, with or without an origin', () => {
    expect(archiveDescription('{"format":1}')).toEqual({ format: 1 })
    const origin = { instance: 'https://slides.example', slug: 'bilan', published: null }
    expect(archiveDescription(JSON.stringify({ format: 1, origin }))).toEqual({ format: 1, origin })
  })

  it('refuses an unknown format, an invalid text and a malformed origin', () => {
    expect(archiveDescription('{"format":2}')).toEqual({ problem: 'format-unknown' })
    expect(archiveDescription('{"format":"1"}')).toEqual({ problem: 'format-unknown' })
    expect(archiveDescription('{}')).toEqual({ problem: 'description-invalid' })
    expect(archiveDescription('[1]')).toEqual({ problem: 'description-invalid' })
    expect(archiveDescription('{"format":1')).toEqual({ problem: 'description-invalid' })
    expect(archiveDescription('{"format":1,"extra":true}')).toEqual({ problem: 'description-invalid' })
    for (const origin of [
      { instance: 'https://slides.example/path', slug: 'bilan', published: null },
      { instance: 'https://slides.example', slug: '../bilan', published: null },
      { instance: 'https://slides.example', slug: 'bilan', published: 'abc' },
      { instance: 'https://slides.example', slug: 'bilan' },
    ])
      expect(archiveDescription(JSON.stringify({ format: 1, origin }))).toEqual({ problem: 'origin-invalid' })
  })
})

describe('the layout of an archive (deckArchiveLayout)', () => {
  const image = `media/${'0'.repeat(32)}.png`

  it('reads the deck, the description, the folder media/ and the images', () => {
    expect(judge(['bilan.md', 'vignettes.json', 'media/', image])).toEqual({
      kinds: [
        { kind: 'deck', path: 'bilan.md', slug: 'bilan' },
        { kind: 'description', path: 'vignettes.json' },
        { kind: 'ignored' },
        { kind: 'image', path: image, name: `${'0'.repeat(32)}.png` },
      ],
      end: { slug: 'bilan' },
    })
  })

  it('refuses a name that leaves the root or is written otherwise', () => {
    for (const name of ['../x.md', '/x.md', 'C:/x.md', 'media\\x.png', 'media/../a.md', './a.md', 'media//x.png', 'a\uFFFD.md', 'a\0b.md', ''])
      expect(judge([name])).toEqual({ problem: 'unsafe-name', name })
  })

  it('refuses a duplicate, an unknown entry, two decks and an invalid slug', () => {
    expect(judge(['bilan.md', 'bilan.md'])).toEqual({ problem: 'duplicate-entry', name: 'bilan.md' })
    expect(judge(['bilan.md', 'notes.txt'])).toEqual({ problem: 'unknown-entry', name: 'notes.txt' })
    expect(judge(['bilan.md', 'media/photo.png'])).toEqual({ problem: 'unknown-entry', name: 'media/photo.png' })
    expect(judge(['bilan.md', 'media/sub/'])).toEqual({ problem: 'unknown-entry', name: 'media/sub/' })
    expect(judge(['bilan.md', 'autre.md'])).toEqual({ problem: 'two-decks', name: 'autre.md' })
    expect(judge(['-bilan.md'])).toEqual({ problem: 'invalid-slug', name: '-bilan.md' })
    expect(judge(['media/x.md'])).toEqual({ problem: 'unknown-entry', name: 'media/x.md' })
  })

  it('asks for a deck and a description once every name is read', () => {
    expect(judge(['vignettes.json'])).toMatchObject({ end: { problem: 'no-deck' } })
    expect(judge(['bilan.md'])).toMatchObject({ end: { problem: 'description-missing' } })
  })

  it('refuses an image past the bound of the format', () => {
    const names = Array.from({ length: MAX_ARCHIVE_IMAGES + 1 }, (_, index) => `media/${index.toString(16).padStart(32, '0')}.png`)
    expect(judge(['bilan.md', 'vignettes.json', ...names.slice(0, -1)])).toMatchObject({ end: { slug: 'bilan' } })
    expect(judge(['bilan.md', ...names])).toEqual({ problem: 'too-many-images' })
  })

  it('ignores the folder __MACOSX/ of the Finder', () => {
    expect(judge(['__MACOSX/', '__MACOSX/._bilan.md', 'bilan.md', 'vignettes.json'])).toMatchObject({ end: { slug: 'bilan' } })
  })

  it('ignores the .DS_Store files', () => {
    expect(judge(['.DS_Store', 'bilan.md', 'media/.DS_Store', 'vignettes.json'])).toMatchObject({ end: { slug: 'bilan' } })
  })

  it('reads the entries under one root folder', () => {
    expect(judge(['bilan/', 'bilan/bilan.md', 'bilan/vignettes.json', 'bilan/media/', `bilan/${image}`, '__MACOSX/bilan/._bilan.md'])).toMatchObject({
      kinds: [{ kind: 'ignored' }, { kind: 'deck', slug: 'bilan' }, { kind: 'description' }, { kind: 'ignored' }, { kind: 'image' }, { kind: 'ignored' }],
      end: { slug: 'bilan' },
    })
    expect(judge(['bilan/bilan.md', 'vignettes.json'])).toEqual({ problem: 'unknown-entry', name: 'vignettes.json' })
    expect(judge(['bilan.md', 'bilan/vignettes.json'])).toEqual({ problem: 'unknown-entry', name: 'bilan/vignettes.json' })
    expect(judge(['a/b/bilan.md'])).toEqual({ problem: 'unknown-entry', name: 'a/b/bilan.md' })
    expect(judge(['deck/bilan.md', 'abcd/vignettes.json'])).toEqual({ problem: 'unknown-entry', name: 'abcd/vignettes.json' })
    expect(judge(['bilan/', 'bilan.md'])).toEqual({ problem: 'unknown-entry', name: 'bilan.md' })
  })
})

/** The deck of an archive, which the test expects the archive to give. */
async function archiveDeck(text: string, entries: readonly ArchiveEntry[]) {
  const deck = await deckFromArchive(text, entries)
  if (isArchiveProblem(deck))
    throw new Error(deck.problem)
  return deck
}

describe('the deck of an archive (deckFromArchive)', () => {
  it('sends the images of the text under their uploaded name, from the entry each path reaches', async () => {
    const png = await mediaName(PNG, 'image/png')
    const text = `![a](media/${png})\n\n![b](./media/${png})\n\n![c](media/../media/${png}#x)\n`
    const deck = await archiveDeck(text, [{ path: `media/${png}`, data: PNG }])
    expect(deck.text).toBe(`![a](/media/${png})\n\n![b](/media/${png})\n\n![c](/media/${png}#x)\n`)
    expect(deck.images.map(({ path, name, type }) => ({ path, name, type }))).toEqual([
      { path: `media/${png}`, name: png, type: 'image/png' },
      { path: `./media/${png}`, name: png, type: 'image/png' },
      { path: `media/../media/${png}`, name: png, type: 'image/png' },
    ])
    expect(checkDeckFiles(text, deck.facts)).toEqual([])
  })

  it('gives a path without an entry as missing, one that goes above the root as outside, and bytes of no image as untyped', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    const name = await mediaName(bytes, 'image/png')
    const text = `![a](media/absent.png)\n\n![b](../photo.png)\n\n![c](media/${name})\n\n![d](../root/media/${name})\n`
    const deck = await archiveDeck(text, [{ path: `media/${name}`, data: bytes }])
    expect(deck.images).toEqual([])
    expect(checkDeckFiles(text, deck.facts).map(problem => problem.check)).toEqual(['image-missing', 'image-outside-deck', 'image-type', 'image-outside-deck'])
  })

  it('refuses an image whose name is not the digest of its bytes', async () => {
    const name = `media/${'f'.repeat(32)}.png`
    expect(await deckFromArchive(`![a](${name})\n`, [{ path: name, data: PNG }])).toEqual({ problem: 'image-misnamed', name })
  })
})
