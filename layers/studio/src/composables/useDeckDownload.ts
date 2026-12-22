import type { DeckDraftSource } from '#shared/presentations'
import type { Base } from '@vignettes/core/digest'
import { FIRST_SPACE } from '#shared/spaces'
import { archiveImages, deckArchiveEntries, isArchiveProblem, MAX_ARCHIVE_IMAGES, MAX_ARCHIVE_MEGABYTES, pulledImageNames, writtenArchiveProblem } from '@vignettes/core/deck'
import { textBase } from '@vignettes/core/digest'
import { saveFile } from '@vignettes/nuxt/save-file'
import { catalogApi, deckApi, mediaApi } from '../api'
import { requestErrorMessage } from '../utils/request-error'
import { saveTextFile } from '../utils/save-file'
import { useAppSession } from './useAppSession'

/**
 * The download of a text of a deck (docs/decisions/0034-carry-a-deck-and-its-images-in-one-archive.md):
 * the archive of the deck when the text cites uploaded images, its `.md` file
 * otherwise. The archive names the space and the version the text comes
 * from, which `vignettes push` reads as the base of the archive. An image that
 * does not answer keeps its address `/media/<name>` in the text; a deck past
 * the bounds of an archive, or none of whose images answers, gives its `.md`.
 */
export function useDeckDownload() {
  const { t } = useI18n()
  const toast = useToast()
  const { space } = useAppSession()

  const warn = (title: string) => toast.add({ title, icon: 'i-lucide-triangle-alert', color: 'warning' })
  const tooLarge = (name: string, raw: string) => {
    warn(t('catalog.deck.archive.tooLarge', { megabytes: MAX_ARCHIVE_MEGABYTES, images: MAX_ARCHIVE_IMAGES }))
    saveTextFile(`${name}.md`, raw, 'text/markdown')
  }

  /** Saves `raw` as `<name>.zip` with its images, or as `<name>.md`; `base` gives the version it comes from, read only for an archive. */
  async function save(name: string, slug: string, raw: string, base: () => Promise<Base>) {
    if (!pulledImageNames(raw).length)
      return saveTextFile(`${name}.md`, raw, 'text/markdown')
    // An image that does not answer keeps its address, as one the archive could not carry.
    const kept = await archiveImages(raw, image => mediaApi.read($fetch, image).then(buffer => new Uint8Array(buffer)).catch(() => undefined))
    if (isArchiveProblem(kept))
      return tooLarge(name, raw)
    const { images, left } = kept
    if (!images.length) {
      warn(t('catalog.deck.archive.noImage'))
      return saveTextFile(`${name}.md`, raw, 'text/markdown')
    }
    const { writeDeckArchive } = await import('@vignettes/archive')
    const spaceId = space.value?.id ?? FIRST_SPACE
    const origin = { instance: location.origin, ...(spaceId !== FIRST_SPACE && { space: spaceId }), slug, ...await base() }
    const entries = deckArchiveEntries({ slug, raw, images, origin })
    const archive = writeDeckArchive(entries)
    if (writtenArchiveProblem(entries, archive))
      return tooLarge(name, raw)
    saveFile(`${name}.zip`, new Blob([archive as Uint8Array<ArrayBuffer>], { type: 'application/zip' }))
    if (left)
      warn(t('catalog.deck.archive.imagesMissing', { count: left }, left))
  }

  /** The versions the instance holds: its published version and, when it has one, its draft. */
  const instanceBase = (source: DeckDraftSource) =>
    textBase({ published: source.publishedRaw, ...(source.from === 'draft' && { draft: source.content }) })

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
    const raw = await catalogApi.deckMarkdown($fetch, slug)
    await save(slug, slug, raw, () => textBase({ published: raw }))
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
