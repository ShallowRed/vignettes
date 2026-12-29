import { isFrozen } from '#shared/presentations'
import { bundleDeckDir } from '@vignettes/freeze/descriptor'
import { servedText } from '../../reading/served-text'
import { gateDeckAccess, gateOptionsOf } from '../../utils/access'
import { deckDirectory, publishedSource } from '../../utils/sources'

/**
 * GET /api/p/:alias: resolve an alias through the directory and serve content
 * per lifecycle: live (the published markdown) or frozen/archived (report the
 * static bundle URL). The body is always the deck's published database version.
 *
 * @throws {400} the alias is missing
 * @throws {404} no deck has this alias, or it has no published version
 */
export default defineEventHandler(async (event) => {
  const alias = getRouterParam(event, 'alias')
  if (!alias) {
    throw createError({ statusCode: 400, statusMessage: 'alias parameter is required' })
  }

  const entry = await deckDirectory.resolveAlias(alias)
  if (!entry) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  // Every deck (live or frozen) serves its published database version; frozen
  // decks keep it for gating even though the body itself is a static bundle.
  const stub = (await publishedSource.load(entry.slug))?.raw ?? null
  if (stub == null) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not found',
    })
  }

  const gate = await gateOptionsOf(entry.slug, { lifecycle: entry.lifecycle, folderStatus: entry.access })
  if (!gate)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })

  // The gate comes before the frozen redirect, so a frozen private deck is not
  // served for having a bundle.
  await gateDeckAccess(event, gate)

  // Frozen/archived: content is a static bundle; report the target to redirect to.
  if (isFrozen(entry)) {
    const bundle = entry.frozenBundle ?? entry.slug
    return {
      lifecycle: entry.lifecycle,
      frozenUrl: `/frozen/${bundle}/slides/${bundleDeckDir(entry.slug)}/`,
      content: '',
    }
  }

  return { lifecycle: entry.lifecycle, slug: entry.slug, content: servedText(stub) }
})
