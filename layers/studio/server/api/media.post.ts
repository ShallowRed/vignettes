import type { ImageRefusal, MediaRefusal } from '@vignettes/core/media'
import { isPrivileged } from '#shared/access'
import { isDeckSlug } from '@vignettes/core/deck'
import { IMAGE_FORMAT_NAMES, MAX_MEDIA_MEGABYTES, readImage } from '@vignettes/core/media'
import { assertCanEditDeck, roleRefusal } from '../utils/access'
import { getActor } from '../utils/actor'
import { storeMedia } from '../utils/media-store'
import { useDeckMeta, useMediaIndex } from '../utils/sources'

const IMAGE_REFUSALS: Record<ImageRefusal, (mime: string) => { statusCode: number, statusMessage: string }> = {
  type: mime => ({ statusCode: 415, statusMessage: `Unsupported image type ${mime || '(none)'}: the accepted formats are ${IMAGE_FORMAT_NAMES.join(', ')}` }),
  size: () => ({ statusCode: 413, statusMessage: `The image weighs more than the ${MAX_MEDIA_MEGABYTES} MB limit` }),
  content: mime => ({ statusCode: 415, statusMessage: `The content of the file does not match its declared type ${mime}` }),
}

/**
 * POST /api/media?deck=<slug> — upload an image. Allowed to privileged roles, and
 * to anyone who may edit the named deck (an `editor` grant): the editor offers
 * paste/drop to every writer, so the upload must follow the same right or a
 * collaborator hits a 403 mid-edit. The file is content-hashed and stored by
 * `storeMedia`. Returns an app-relative `/media/<hash>.<ext>` src so the stored markdown never hardcodes a
 * bucket URL. The bytes of the file decide its type.
 * The upload records the deck in the media index, which `/media/**` reads to
 * decide who may see the image. A refusal names its cause in its message
 * and, for the editor to word it in the interface language, in `data.reason`.
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event).deck
  const deck = typeof query === 'string' && isDeckSlug(query) ? query : undefined
  const actor = await getActor(event)
  if (!isPrivileged(actor.role)) {
    if (!deck) {
      throw createError({
        statusCode: roleRefusal(actor),
        statusMessage: 'Owner or editor role required, or an editor grant on the deck being edited',
      })
    }
    await assertCanEditDeck(event, deck)
  }

  const parts = await readMultipartFormData(event)
  const file = parts?.find(p => p.name === 'file' && p.filename)
  if (!file || !file.data?.length)
    throw createError({ statusCode: 400, statusMessage: 'Expected a `file` upload' })

  const mime = file.type || ''
  const image = await readImage({ type: mime, size: file.data.length, bytes: () => file.data })
  if ('refusal' in image)
    throw createError({ ...IMAGE_REFUSALS[image.refusal](mime), data: { reason: image.refusal satisfies MediaRefusal } })

  const { name, type } = image
  try {
    await storeMedia(name, file.data, type)
  }
  catch (cause) {
    // The space lacks room for the image.
    if ((cause as { statusCode?: number }).statusCode === 413)
      throw cause
    throw createError({
      statusCode: 503,
      statusMessage: 'The image storage did not accept the file',
      data: { reason: 'storage' satisfies MediaRefusal },
      cause,
    })
  }

  // The draft that references the image is saved a few seconds later.
  if (deck && await useDeckMeta().existsIncludingTrashed(deck))
    await useMediaIndex().record(deck, [name])

  return { src: `/media/${name}` }
})
