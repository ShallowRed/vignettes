import type { SpaceOpening } from '#shared/spaces'
import { assertSignedIn } from '../../utils/access'
import { useInstanceStores } from '../../utils/db'
import { assertOpensSpaces } from '../../utils/space-creation'

/** GET /api/spaces: what the signed-in account may still create. 404 on an instance whose accounts create no space. */
export default defineEventHandler(async (event): Promise<SpaceOpening> => {
  assertOpensSpaces()
  const { id } = await assertSignedIn(event)
  return await useInstanceStores().spaces.opening(id)
})
