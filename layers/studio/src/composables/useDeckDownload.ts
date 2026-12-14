import type { DeckDraftSource } from '#shared/presentations'
import type { Base } from '@vignettes/core/digest'
import { deckArchiveEntries, MAX_ARCHIVE_BYTES, MAX_ARCHIVE_IMAGES, pulledImageNames } from '@vignettes/core/deck'
import { textDigest } from '@vignettes/core/digest'
import { isImageNamed, MAX_MEDIA_BYTES } from '@vignettes/core/media'
import { saveFile } from '@vignettes/nuxt/save-file'
import { catalogApi, deckApi, mediaApi } from '../api'
import { requestErrorMessage } from '../utils/request-error'
import { saveTextFile } from '../utils/save-file'

/**
 * The download of a text of a deck (docs/decisions/0034-carry-a-deck-and-its-images-in-one-archive.md):
 * the archive of the deck when the text cites uploaded images, its `.md` file
 * otherwise. The archive names the version of the instance the text comes
 * from, which `vignettes push` reads as the base of the archive. An image that
 * does not answer keeps its address `/media/<name>` in the text; a deck past
 * the bounds of an archive, or none of whose images answers, gives its `.md`.
 */
export function useDeckDownload() {
  const { t } = useI18n()
  const toast = useToast()

  const warn = (title: string) => toast.add({ title, icon: 'i-lucide-triangle-alert', color: 'warning' })
  const tooLarge = (name: string, raw: string) => {
    warn(t('catalog.deck.archive.tooLarge', { megabytes: MAX_ARCHIVE_BYTES / 1024 / 1024, images: MAX_ARCHIVE_IMAGES }))
    saveTextFile(`${name}.md`, raw, 'text/markdown')
  }

  /** Saves `raw` as `<name>.zip` with its images, or as `<name>.md`; `base` gives the version it comes from, read only for an archive. */
  async function save(name: string, slug: string, raw: string, base: () => Promise<Base>) {
    const names = pulledImageNames(raw)
    if (!names.length)
      return saveTextFile(`${name}.md`, raw, 'text/markdown')
    if (names.length > MAX_ARCHIVE_IMAGES)
      return tooLarge(name, raw)
    const { writeDeckArchive } = await import('@vignettes/archive')
    const images: { name: string, data: Uint8Array }[] = []
    let bytes = 0
    for (const image of names) {
      // An image the archive could not carry, as `vignettes pull` reads it, keeps its address too.
      const data = await mediaApi.read($fetch, image).then(buffer => new Uint8Array(buffer)).catch(() => undefined)
      if (!data || data.length > MAX_MEDIA_BYTES || !await isImageNamed(data, image))
        continue
      bytes += data.length
      if (bytes > MAX_ARCHIVE_BYTES)
        return tooLarge(name, raw)
      images.push({ name: image, data })
    }
    if (!images.length) {
      warn(t('catalog.deck.archive.noImage'))
      return saveTextFile(`${name}.md`, raw, 'text/markdown')
    }
    const entries = deckArchiveEntries({ slug, raw, images, origin: { instance: location.origin, slug, ...await base() } })
    const archive = writeDeckArchive(entries)
    // The reading of an archive bounds the file and the sum of its entries.
    if (archive.length > MAX_ARCHIVE_BYTES || entries.reduce((sum, entry) => sum + entry.data.length, 0) > MAX_ARCHIVE_BYTES)
      return tooLarge(name, raw)
    saveFile(`${name}.zip`, new Blob([archive as Uint8Array<ArrayBuffer>], { type: 'application/zip' }))
    if (images.length < names.length)
      warn(t('catalog.deck.archive.imagesMissing', { count: names.length - images.length }, names.length - images.length))
  }

  /** The versions the instance holds: the digest of its published version and, when it has one, of its draft. */
  async function instanceBase(source: DeckDraftSource): Promise<Base> {
    return {
      published: source.publishedRaw === null ? null : await textDigest(source.publishedRaw),
      ...(source.from === 'draft' && { draft: await textDigest(source.content) }),
    }
  }

  async function run(action: () => Promise<void>) {
    try {
      await action()
    }
    catch (e) {
      toast.add({ title: requestErrorMessage(e, t('catalog.deck.downloadFailed')), icon: 'i-lucide-triangle-alert', color: 'error' })
    }
  }

  /** The published version, as a reader of the deck downloads it: its archive comes from that version alone. */
  const downloadPublished = (slug: string) => run(async () => {
    const raw = await catalogApi.deckMarkdown($fetch, slug, 'published')
    await save(slug, slug, raw, async () => ({ published: await textDigest(raw) }))
  })

  /** The draft, or the published version when the deck has no draft, with the versions the instance holds. */
  const downloadDraft = (slug: string) => run(async () => {
    const source = await deckApi.loadDraft($fetch, slug)
    await save(t('catalog.deck.draftFileName', { slug }), slug, source.content, () => instanceBase(source))
  })

  /**
   * A text of the history: the current draft names the versions the instance
   * holds, as `downloadDraft`; a version or a snapshot names the published
   * version the instance holds at the download, the one a push of the archive
   * would replace.
   */
  const downloadText = (name: string, slug: string, raw: string, current: boolean) => run(() => save(name, slug, raw, async () => {
    const base = await instanceBase(await deckApi.loadDraft($fetch, slug))
    return current ? base : { published: base.published }
  }))

  return { downloadPublished, downloadDraft, downloadText }
}
