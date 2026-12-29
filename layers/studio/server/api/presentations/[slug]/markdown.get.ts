import { assertCanEditDeck, gateDeckAccess, gateOptionsOf } from '../../../utils/access'
import { currentDraftText } from '../../../utils/collab'
import { useDbContent } from '../../../utils/sources'

/**
 * GET /api/presentations/:slug/markdown: the published Markdown of a deck, as
 * the file `<slug>.md`. `?draft` sends the draft to whoever may edit the deck,
 * or the published text without a draft.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug) {
    throw createError({ statusCode: 400, statusMessage: 'Slug parameter is required' })
  }

  let raw: string | null | undefined
  if ('draft' in getQuery(event)) {
    await assertCanEditDeck(event, slug)
    raw = await currentDraftText(slug) ?? (await useDbContent().source.load(slug))?.raw
  }
  else {
    raw = (await useDbContent().source.load(slug))?.raw
    const gate = raw ? await gateOptionsOf(slug) : null
    if (!gate)
      throw createError({ statusCode: 404, statusMessage: 'Not found' })
    await gateDeckAccess(event, gate)
  }
  if (!raw) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  setResponseHeader(event, 'content-type', 'text/markdown; charset=utf-8')
  setResponseHeader(event, 'content-disposition', `attachment; filename="${slug}.md"`)
  return raw
})
