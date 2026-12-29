import { spacePath } from '#shared/origins/space-address'
import { RECETTE_PERSONAS } from '#shared/recette/personas'
import { getActor } from '../../utils/actor'
import { serverConfig } from '../../utils/config'
import { assertRecette, isRecetteSeeded, recetteCounts, recetteImages } from '../../utils/recette'
import { firstSpaceName } from '../../utils/space'

/**
 * GET /api/recette/status: the kit's state for the page. Opening it as an owner
 * issues the pass; afterwards any persona may read it with that pass. The
 * recette of the branch is read by `GET /api/recette/branch`.
 *
 * @throws {403} the request comes from no owner and carries no pass of one
 * @throws {404} the kit is off, or the space is not the first one
 */
export default defineEventHandler(async (event) => {
  const pass = await assertRecette(event)
  const actor = await getActor(event)
  return {
    // A visitor without an account reads the catalog at the address of the space.
    catalog: serverConfig().spaceAddresses ? spacePath(await firstSpaceName(), '/') : '/',
    owner: pass.user.login,
    current: { login: actor.login ?? null, role: actor.role },
    seeded: await isRecetteSeeded(),
    counts: recetteCounts(),
    personas: RECETTE_PERSONAS,
    images: await recetteImages(),
  }
})
