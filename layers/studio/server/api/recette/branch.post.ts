import process from 'node:process'
import { assertRecette } from '../../utils/recette'
import { seedBranchDecks } from '../../utils/recette-branch'

/**
 * POST /api/recette/branch: replace the trial decks of the branch recette with
 * their file. Development only: staging opens the kit, never the working tree.
 *
 * @throws {400} `deck-limit`: the trial decks would take the space past its limit of decks
 * @throws {403} the request comes from no owner and carries no pass of one
 * @throws {404} the kit is off, the space is not the first one, or the server is not in development
 */
export default defineEventHandler(async (event) => {
  if (!import.meta.dev)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await assertRecette(event)
  return { decks: await seedBranchDecks(process.cwd(), { replace: true }) }
})
