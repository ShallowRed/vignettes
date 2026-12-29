import { assertOpensSpaces } from '../../utils/space-creation'
import { closeAccount } from '../../utils/space-lifecycle'

/**
 * POST /api/account/close: closes the signed-in account and its personal space.
 * `data.spaces` of a refusal names the spaces that hold the account.
 *
 * @throws {403} `space-suspended`: the operator suspended a space that has no other open owner
 * @throws {409} `sole-owner`: a team would have no open owner
 */
export default defineEventHandler(async (event) => {
  assertOpensSpaces()
  await closeAccount(event)
  return { closed: true }
})
