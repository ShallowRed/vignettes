import { assertOpensSpaces } from '../../../utils/space-creation'
import { endMembership } from '../../../utils/space-lifecycle'

/**
 * POST /api/spaces/:id/leave: the signed-in account leaves the space, whose
 * decks stay. A suspended or closed space is left in the same way.
 *
 * @throws {409} `last-owner`: the account is the only open owner of the space
 */
export default defineEventHandler(async (event) => {
  assertOpensSpaces()
  await endMembership(event)
  return { left: true }
})
