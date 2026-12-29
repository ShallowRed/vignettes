import { assertOpensSpaces } from '../../../utils/space-creation'
import { changeSpace } from '../../../utils/space-lifecycle'

/**
 * POST /api/spaces/:id/close: an owner closes the space, which answers nobody
 * until one of its owners reopens it. 404 on an instance whose accounts create
 * no space, and for a space the account has not joined.
 *
 * @throws {403} `space-suspended`: the operator suspended the space
 * @throws {403} `first-space`: the first space of the instance stays open
 */
export default defineEventHandler(async (event) => {
  assertOpensSpaces()
  await changeSpace(event, 'close')
  return { closed: true }
})
