import { assertOpensSpaces } from '../../utils/space-creation'
import { closeAccount } from '../../utils/space-lifecycle'

/**
 * POST /api/account/close: closes the signed-in account and its personal space.
 * The refusal names the spaces that hold the account: 409 `sole-owner` for the
 * ones it would leave without an open owner, 403 `space-suspended`.
 */
export default defineEventHandler(async (event) => {
  assertOpensSpaces()
  await closeAccount(event)
  return { closed: true }
})
