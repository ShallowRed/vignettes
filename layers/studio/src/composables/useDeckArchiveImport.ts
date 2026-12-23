import type { ArchiveProblem, LocalImage } from '@vignettes/core/deck'
import { deckFromArchive, isArchiveProblem, MAX_ARCHIVE_BYTES, uploadedImageSlides } from '@vignettes/core/deck'
import { mediaApi } from '../api'

/** An image of the archive, with the number of the first slide that shows it: 0 for the front matter, none when the text does not place it. */
export interface PlacedImage extends LocalImage {
  slide?: number
}

/** The deck an archive holds, as the creation window sends it: its slug, the text where each image is `/media/<name>`, and its images. */
export interface ArchiveImport {
  slug: string
  text: string
  /** The images of the text, each once by its name. */
  images: PlacedImage[]
}

/** An image of the archive that the instance did not store, with the file sent and the error of its upload; no error when the instance stored it under another name. */
export interface ImageNotSent {
  image: PlacedImage
  file: File
  error?: unknown
}

/**
 * Creating a deck from its archive (docs/decisions/0034-carry-a-deck-and-its-images-in-one-archive.md),
 * in steps: `read` reads the archive and checks its form, the creation window
 * creates the deck with the text, then `upload` sends the images. An image
 * the instance refuses leaves the deck created, and `upload` sends again the
 * images not sent: an image keeps its name, the digest of its bytes.
 */
export function useDeckArchiveImport() {
  async function read(file: File): Promise<ArchiveImport | ArchiveProblem> {
    if (file.size > MAX_ARCHIVE_BYTES)
      return { problem: 'archive-too-large' }
    const { readDeckArchive } = await import('@vignettes/archive')
    const archive = await readDeckArchive(new Uint8Array(await file.arrayBuffer()))
    if (isArchiveProblem(archive))
      return archive
    const deck = await deckFromArchive(archive.text, archive.entries)
    if (isArchiveProblem(deck))
      return deck
    const slides = uploadedImageSlides(deck.text)
    const images = [...new Map(deck.images.map(image => [image.name, { ...image, slide: slides.get(image.name) }])).values()]
    return { slug: archive.slug, text: deck.text, images }
  }

  /** Sends each image to the media of the deck, and gives those the instance did not store under their name. */
  async function upload(slug: string, images: readonly PlacedImage[]): Promise<ImageNotSent[]> {
    const notSent: ImageNotSent[] = []
    for (const image of images) {
      const file = new File([image.data as Uint8Array<ArrayBuffer>], image.name, { type: image.type })
      try {
        const { src } = await mediaApi.upload($fetch, slug, file)
        if (src !== `/media/${image.name}`)
          notSent.push({ image, file })
      }
      catch (error) {
        notSent.push({ image, file, error })
      }
    }
    return notSent
  }

  return { read, upload }
}
