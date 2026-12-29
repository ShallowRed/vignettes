import { assertRecette, seedRecette } from '../../utils/recette'

/**
 * POST /api/recette/seed: reset and recreate the `recette-*` data set.
 *
 * @throws {400} `deck-limit`: the decks of the kit would take the space past its limit of decks
 * @throws {403} the request comes from no owner and carries no pass of one
 * @throws {404} the kit is off, or the space is not the first one
 * @throws {413} `space-full`: the images of the kit would take the space past its limit
 */
export default defineEventHandler(async (event) => {
  await assertRecette(event)
  return seedRecette()
})
