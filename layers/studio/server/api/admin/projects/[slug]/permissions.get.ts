import { isDeckSlug } from '@vignettes/core/deck'
import { assertCanShareDeck, assertOwner, folderGrantSlug } from '../../../../utils/access'
import { folderGrantScope, useDeckMeta, useProjectPermissionStore } from '../../../../utils/sources'

/**
 * GET /api/admin/projects/:slug/permissions: grants on a top-level folder. The
 * owner reads them for any folder. With `?deck=<slug>` of a deck these grants
 * open (one of the folder or of a live subfolder of it), whoever may share that
 * deck reads them too: its sharing panel lists them beside its own grants.
 *
 * @throws {400} the path is invalid or names a subfolder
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
