import { CopyDeckSchema } from '#shared/spaces/copy'
import { isDeckSlug } from '@vignettes/core/deck'
import { copyDeck } from '../../../utils/space-copy'

/**
 * POST /api/presentations/:slug/copy `{ space, folder? }`: copy a deck to
 * another space of the account, for the owners and the editors of both. The
 * copy is private, with the published text and the draft of the original.
 *
 * @throws {400} `deck-limit`, `text-limit`: the other space lacks room
 * @throws {413} `space-full`, `space-storage-full`: the other space lacks room for the images
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  const parsed = CopyDeckSchema.safeParse(await readBody(event))
  if (!slug || !isDeckSlug(slug) || !parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { space, folder? }' })
  await copyDeck(event, slug, parsed.data)
  setResponseStatus(event, 201)
  return { copied: true }
})
