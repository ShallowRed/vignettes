import { assertOwner } from '../../../utils/access'
import { assertFirstSpace } from '../../../utils/space'
import { invalidateTenantThemes, loadTenantThemes, publishedThemeVersionGaps } from '../../../utils/themes'

/**
 * POST /api/admin/themes/reload: re-read the tenant themes at once, after a
 * `theme:push`. Owner of the first space only: the themes are those of the
 * instance. `gaps` lists the published themes compiled with
 * other theme packages than this instance's.
 *
 * @throws {404} the space is not the first one
 */
export default defineEventHandler(async (event) => {
  assertFirstSpace()
  await assertOwner(event)
  invalidateTenantThemes()
  const registry = await loadTenantThemes()
  return {
    themes: Object.keys(registry.tokens ?? {}),
    aliases: registry.aliases ?? {},
    gaps: publishedThemeVersionGaps(),
  }
})
