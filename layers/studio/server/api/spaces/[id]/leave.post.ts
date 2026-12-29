import { assertOpensSpaces } from '../../../utils/space-creation'
import { endMembership } from '../../../utils/space-lifecycle'

/**
 * POST /api/spaces/:id/leave: the signed-in account leaves the space, whose
 * decks stay. 409 for its only open owner. A suspended or closed space is left
 * in the same way.
 */
export default defineEventHandler(async (event) => {
  assertOpensSpaces()
  await endMembership(event)
  return { left: true }
})
