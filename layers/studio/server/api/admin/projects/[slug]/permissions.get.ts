import { isDeckSlug } from '@vignettes/core/deck'
import { assertCanShareDeck, assertOwner, folderGrantSlug } from '../../../../utils/access'
import { folderGrantScope, useDeckMeta, useProjectPermissionStore } from '../../../../utils/sources'

/**
 * GET /api/admin/projects/:slug/permissions: grants on a top-level folder, for
 * the owner. With `?deck=<slug>`, whoever may share that deck of the folder
 * reads them too, for its sharing panel.
 */
export default defineEventHandler(async (event) => {
  const slug = folderGrantSlug(event)

  // The right to share the deck is checked before its folder, so a slug the
  // actor may not see answers as one that does not exist.
  const deck = getQuery(event).deck
  if (typeof deck === 'string' && isDeckSlug(deck)) {
    await assertCanShareDeck(event, deck)
    if (await folderGrantScope(await useDeckMeta().projectOf(deck)) !== slug)
      await assertOwner(event)
  }
  else {
    await assertOwner(event)
  }

  return await useProjectPermissionStore().listForProject(slug)
})
