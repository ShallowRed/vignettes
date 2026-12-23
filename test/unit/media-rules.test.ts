import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { sha256Hex, textBase, textDigest } from '@vignettes/core/digest'
import { acceptedImageType, IMAGE_EXTENSIONS, IMAGE_FORMAT_NAMES, IMAGE_MIME_TYPES, imageExtFor, isImageNamed, MAX_MEDIA_BYTES, MAX_MEDIA_MEGABYTES, mediaName, mediaNamesIn } from '@vignettes/core/media'
import { describe, expect, it } from 'vitest'

const bytes = (...parts: (string | number[])[]) => Buffer.from(parts.flatMap(part => typeof part === 'string' ? [...Buffer.from(part)] : part))

const SAMPLES: Record<string, Buffer> = {
  'image/png': bytes([0x89], 'PNG\r\n\x1A\n', [0, 0]),
  'image/jpeg': bytes([0xFF, 0xD8, 0xFF, 0xE0]),
  'image/webp': bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '),
  'image/gif': bytes('GIF89a', [1, 0]),
  'image/svg+xml': bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  'image/avif': bytes([0, 0, 0, 24], 'ftypmif1', [0, 0, 0, 0], 'mif1avif'),
}

describe('the rules of an uploaded image', () => {
  it('accepts six types, each with its extension and the name people give it', () => {
    expect(IMAGE_MIME_TYPES).toEqual(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml', 'image/avif'])
    expect(IMAGE_MIME_TYPES.map(imageExtFor)).toEqual(['png', 'jpg', 'webp', 'gif', 'svg', 'avif'])
    expect(IMAGE_FORMAT_NAMES).toEqual(['PNG', 'JPG', 'WEBP', 'GIF', 'SVG', 'AVIF'])
    expect(imageExtFor('image/bmp')).toBeUndefined()
    expect(imageExtFor('toString')).toBeUndefined()
  })

  it('lists the extension of each accepted type, and jpeg', () => {
    for (const type of IMAGE_MIME_TYPES)
      expect(IMAGE_EXTENSIONS).toContain(imageExtFor(type))
    expect(IMAGE_EXTENSIONS).toContain('jpeg')
  })

  it('weighs 10 MiB at most', () => {
    expect(MAX_MEDIA_MEGABYTES).toBe(10)
    expect(MAX_MEDIA_BYTES).toBe(10 * 2 ** 20)
  })

  it('stores a raster image under the type of its bytes, whatever its declared type', () => {
    expect(acceptedImageType('image/png', SAMPLES['image/jpeg']!)).toBe('image/jpeg')
    expect(acceptedImageType('image/svg+xml', SAMPLES['image/png']!)).toBe('image/png')
    expect(acceptedImageType('image/png', bytes('plain text'))).toBeUndefined()
  })

  it('accepts an SVG declared as one, and refuses an SVG declared as another type', () => {
    expect(acceptedImageType('image/svg+xml', SAMPLES['image/svg+xml']!)).toBe('image/svg+xml')
    expect(acceptedImageType('image/png', SAMPLES['image/svg+xml']!)).toBeUndefined()
  })

  it('names an image by the first 32 hexadecimal digits of the SHA-256 of its bytes and the extension of its type', async () => {
    const data = SAMPLES['image/png']!
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 32)
    expect(await mediaName(data, 'image/png')).toBe(`${hash}.png`)
    expect(await mediaName(data, 'image/jpeg')).toBe(`${hash}.jpg`)
  })

  it.each(IMAGE_MIME_TYPES)('recognizes an image of the type %s by its name', async (type) => {
    const name = await mediaName(SAMPLES[type]!, type)
    expect(await isImageNamed(SAMPLES[type]!, name)).toBe(true)
    expect(await isImageNamed(bytes('other'), name)).toBe(false)
  })
})

describe('the media names of a text', () => {
  it('are found wherever the text writes them, each once', async () => {
    const [png, svg] = [await mediaName(SAMPLES['image/png']!, 'image/png'), await mediaName(SAMPLES['image/svg+xml']!, 'image/svg+xml')]
    expect([...mediaNamesIn(`![](/media/${png})\n<!-- /media/${svg}#part -->\n\`${png}\` /media/${'0'.repeat(32)}.bmp`)]).toEqual([png, svg])
  })
})

describe('the digest', () => {
  it('is the SHA-256 that Node computes, in lowercase hexadecimal', async () => {
    for (const data of [...Object.values(SAMPLES), Buffer.alloc(0)])
      expect(await sha256Hex(data)).toBe(createHash('sha256').update(data).digest('hex'))
  })

  it('hashes the UTF-8 bytes of a text', async () => {
    const text = '---\ntitle: Déjà\n---\n\n# Été 🌞\r\n'
    expect(await textDigest(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'))
  })

  it('gives the base of a text read on an instance, the draft named only for the text of the draft', async () => {
    const [published, draft] = [await textDigest('# One\n'), await textDigest('# Two\n')]
    expect(await textBase({ published: '# One\n' })).toEqual({ published })
    expect(await textBase({ published: '# One\n', draft: '# Two\n' })).toEqual({ published, draft })
    expect(await textBase({ published: null, draft: '# Two\n' })).toEqual({ published: null, draft })
  })
})
