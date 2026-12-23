import { Buffer } from 'node:buffer'
import { deflateRawSync } from 'node:zlib'
import { readDeckArchive, writeDeckArchive } from '@vignettes/archive'
import { deckArchiveEntries, isArchiveFileName, MAX_ARCHIVE_BYTES } from '@vignettes/core/deck'
import { mediaName } from '@vignettes/core/media'
import { describe, expect, it } from 'vitest'

const PNG = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3])
const DESCRIPTION = '{"format":1}'

/** An entry written by hand: its name as bytes or text, its bytes, and the sizes its header declares. */
interface HandEntry {
  name: string | Uint8Array
  data: Uint8Array | string
  /** Deflated when true, stored otherwise. */
  deflate?: boolean
  /** The size the header declares for the decompressed bytes. */
  declared?: number
  /** Sets the flag that marks the name as UTF-8. */
  utf8?: boolean
}

/** A zip file written byte by byte: one local header per entry, then the central directory, with a CRC of zero. */
function handZip(entries: readonly HandEntry[]): Uint8Array {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = typeof entry.name === 'string' ? Buffer.from(entry.name) : Buffer.from(entry.name)
    const raw = typeof entry.data === 'string' ? Buffer.from(entry.data) : Buffer.from(entry.data)
    const data = entry.deflate ? deflateRawSync(raw) : raw
    const flags = entry.utf8 === false ? 0 : 0x800
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034B50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(flags, 6)
    header.writeUInt16LE(entry.deflate ? 8 : 0, 8)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(entry.declared ?? raw.length, 22)
    header.writeUInt16LE(name.length, 26)
    parts.push(header, name, data)
    const record = Buffer.alloc(46)
    record.writeUInt32LE(0x02014B50, 0)
    record.writeUInt16LE(20, 4)
    record.writeUInt16LE(20, 6)
    record.writeUInt16LE(flags, 8)
    record.writeUInt16LE(entry.deflate ? 8 : 0, 10)
    record.writeUInt32LE(data.length, 20)
    record.writeUInt32LE(entry.declared ?? raw.length, 24)
    record.writeUInt16LE(name.length, 28)
    record.writeUInt32LE(offset, 42)
    central.push(record, name)
    offset += header.length + name.length + data.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054B50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...parts, directory, end]))
}

it('recognizes the file of an archive by its extension, whatever its case', () => {
  expect(['bilan.zip', 'BILAN.ZIP', 'bilan.md', 'bilan.zip.md'].map(isArchiveFileName)).toEqual([true, true, false, false])
})

describe('the archive of a deck written then read', () => {
  it('gives back the text of the archive, its description and its images', async () => {
    const png = await mediaName(PNG, 'image/png')
    const origin = { instance: 'https://slides.example', slug: 'bilan', published: 'a'.repeat(64) }
    const entries = deckArchiveEntries({ slug: 'bilan', raw: `# Bilan\n\n![a](/media/${png})\n`, images: [{ name: png, data: PNG }], origin })
    const bytes = writeDeckArchive(entries)
    expect(await readDeckArchive(bytes)).toEqual({
      slug: 'bilan',
      text: `# Bilan\n\n![a](media/${png})\n`,
      description: { format: 1, origin },
      entries: [{ path: `media/${png}`, data: PNG }],
    })
    expect(writeDeckArchive(entries)).toEqual(bytes)
    // The date of the first local header: 1 January 1980, 00:00.
    expect([...bytes.subarray(10, 14)]).toEqual([0, 0, 33, 0])
  })

  it('gives back the text without its byte order mark, which would hide its frontmatter', async () => {
    const read = await readDeckArchive(writeDeckArchive(deckArchiveEntries({ slug: 'deck', raw: '\uFEFF---\ntitle: Bilan\n---\n', images: [] })))
    expect(read).toMatchObject({ text: '---\ntitle: Bilan\n---\n' })
  })

  it('gives back each image of a deck of two images with its own bytes', async () => {
    const other = new Uint8Array([...PNG.subarray(0, 8), 4, 5, 6])
    const images = await Promise.all([PNG, other].map(async data => ({ name: await mediaName(data, 'image/png'), data })))
    const raw = `# Bilan\n\n${images.map(({ name }) => `![a](/media/${name})`).join('\n\n')}\n`
    const read = await readDeckArchive(writeDeckArchive(deckArchiveEntries({ slug: 'bilan', raw, images })))
    expect(read).toMatchObject({ entries: expect.arrayContaining(images.map(({ name, data }) => ({ path: `media/${name}`, data }))) })
  })

  it('reads a hand-written archive under one root folder, with the files of the Finder', async () => {
    const png = await mediaName(PNG, 'image/png')
    const read = await readDeckArchive(handZip([
      { name: 'bilan/', data: '' },
      { name: 'bilan/bilan.md', data: `![a](media/${png})\n`, deflate: true },
      { name: 'bilan/vignettes.json', data: DESCRIPTION },
      { name: 'bilan/.DS_Store', data: 'finder' },
      { name: `bilan/media/${png}`, data: PNG },
      { name: '__MACOSX/bilan/._bilan.md', data: 'resource fork' },
    ]))
    expect(read).toMatchObject({ slug: 'bilan', entries: [{ path: `media/${png}`, data: PNG }] })
  })
})

describe('the refusals of the reading of an archive (readDeckArchive)', () => {
  const deck = { name: 'bilan.md', data: '# Bilan\n' }
  const description = { name: 'vignettes.json', data: DESCRIPTION }

  it('refuses a file past the bound before opening it', async () => {
    expect(await readDeckArchive(new Uint8Array(MAX_ARCHIVE_BYTES + 1))).toEqual({ problem: 'archive-too-large' })
  })

  it('refuses a name that leaves the root, before reading its content', async () => {
    for (const name of ['../x.md', '/x.md', 'media\\x.png', 'media/../a.md'])
      expect(await readDeckArchive(handZip([{ name, data: new Uint8Array(20 * 1024 * 1024), deflate: true }, deck, description]))).toEqual({ problem: 'unsafe-name', name })
  })

  it('refuses two entries of the same name, an unknown entry and a second deck', async () => {
    expect(await readDeckArchive(handZip([deck, deck, description]))).toEqual({ problem: 'duplicate-entry', name: 'bilan.md' })
    expect(await readDeckArchive(handZip([deck, description, { name: 'notes.txt', data: 'x' }]))).toEqual({ problem: 'unknown-entry', name: 'notes.txt' })
    expect(await readDeckArchive(handZip([deck, description, { name: 'autre.md', data: 'x' }]))).toEqual({ problem: 'two-decks', name: 'autre.md' })
  })

  it('stops on an entry that declares 10 bytes and holds 20 MiB', async () => {
    const bomb = { name: `media/${'0'.repeat(32)}.png`, data: new Uint8Array(20 * 1024 * 1024), deflate: true, declared: 10 }
    expect(await readDeckArchive(handZip([deck, description, bomb]))).toEqual({ problem: 'entry-too-large', name: bomb.name })
  })

  it('stops when the sum of the decompressed bytes passes the bound', async () => {
    const images = Array.from({ length: 40 }, (_, index) => ({ name: `media/${index.toString(16).padStart(32, '0')}.png`, data: new Uint8Array(5 * 1024 * 1024), deflate: true }))
    expect(await readDeckArchive(handZip([deck, description, ...images]))).toEqual({ problem: 'archive-too-large' })
  })

  it('refuses a deck that is not UTF-8, and a name marked UTF-8 that is not', async () => {
    expect(await readDeckArchive(handZip([{ name: 'bilan.md', data: new Uint8Array([0x23, 0x20, 0xE9]) }, description]))).toEqual({ problem: 'deck-not-utf8' })
    const latin = new Uint8Array([0x62, 0xE9, 0x2E, 0x6D, 0x64])
    expect(await readDeckArchive(handZip([{ name: latin, data: 'x' }, description]))).toMatchObject({ problem: 'unsafe-name' })
    expect(await readDeckArchive(handZip([{ name: latin, data: 'x', utf8: false }, description]))).toMatchObject({ problem: 'unsafe-name' })
  })

  it('refuses an archive without a deck or a description, and a description of an unknown format or past its bound', async () => {
    expect(await readDeckArchive(handZip([description]))).toEqual({ problem: 'no-deck' })
    expect(await readDeckArchive(handZip([deck]))).toEqual({ problem: 'description-missing' })
    expect(await readDeckArchive(handZip([deck, { name: 'vignettes.json', data: '{"format":2}' }]))).toEqual({ problem: 'format-unknown' })
    expect(await readDeckArchive(handZip([deck, { name: 'vignettes.json', data: `{"format":1,"x":"${'x'.repeat(5000)}"}` }]))).toEqual({ problem: 'entry-too-large', name: 'vignettes.json' })
  })

  it('refuses a truncated archive and bytes that are no zip', async () => {
    const whole = handZip([deck, description, { name: `media/${'0'.repeat(32)}.png`, data: new Uint8Array(100_000), deflate: true }])
    expect(await readDeckArchive(whole.subarray(0, 200))).toEqual({ problem: 'archive-unreadable' })
    expect(await readDeckArchive(new TextEncoder().encode('# Bilan\n'))).toEqual({ problem: 'archive-unreadable' })
  })
})
