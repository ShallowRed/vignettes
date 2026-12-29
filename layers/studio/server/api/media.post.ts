import type { ImageRefusal, MediaRefusal } from '@vignettes/core/media'
import { isPrivileged } from '#shared/access'
import { isDeckSlug } from '@vignettes/core/deck'
import { IMAGE_FORMAT_NAMES, MAX_MEDIA_MEGABYTES, readImage } from '@vignettes/core/media'
import { assertCanEditDeck, roleRefusal } from '../utils/access'
import { getActor } from '../utils/actor'
import { storeMedia } from '../utils/media-store'
import { useDeckMeta, useMediaIndex } from '../utils/sources'

function imageRefusal(reason: ImageRefusal, mime: string): Error {
  switch (reason) {
    case 'type':
      return createError({ statusCode: 415, statusMessage: `Unsupported image type ${mime || '(none)'}: the accepted formats are ${IMAGE_FORMAT_NAMES.join(', ')}`, data: { reason: 'type' satisfies MediaRefusal } })
    case 'size':
      return createError({ statusCode: 413, statusMessage: `The image weighs more than the ${MAX_MEDIA_MEGABYTES} MB limit`, data: { reason: 'size' satisfies MediaRefusal } })
    case 'content':
      return createError({ statusCode: 415, statusMessage: `The content of the file does not match its declared type ${mime}`, data: { reason: 'content' satisfies MediaRefusal } })
  }
}

/**
 * POST /api/media?deck=<slug>: upload an image, and answer its `src`,
 * `/media/<hash>.<ext>`, which names no bucket. An owner, an editor, or whoever
 * may edit the named deck: the editor offers paste and drop to every writer. The
 * bytes of the file decide its type.
 *
 * The upload records the deck in the media index, which `/media/**` reads to
 * decide who may see the image. The editor words a refusal in the language of
 * the interface from `data.reason`.
 *
 * @throws {400} the request holds no `file`
 * @throws {413} `size`: the image weighs more than `MAX_MEDIA_MEGABYTES`
 * @throws {413} `space-full`: the image would take the space past its limit, which `data.limit` gives in bytes
 * @throws {415} `type`: the format is not accepted
 * @throws {415} `content`: the bytes do not match the declared type
 * @throws {503} `storage`: the storage did not take the file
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
    throw imageRefusal(image.refusal, mime)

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
