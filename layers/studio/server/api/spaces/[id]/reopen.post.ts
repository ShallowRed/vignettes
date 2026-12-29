import { assertSpaceAddresses, changeSpace } from '../../../utils/space-lifecycle'

/**
 * POST /api/spaces/:id/reopen: an owner opens a closed space again, as it was.
 * An instance that stopped creating spaces still answers it.
 *
 * @throws {403} `space-suspended`: the operator suspended the space
 * @throws {403} `first-space`: the first space of the instance stays open
 */
export default defineEventHandler(async (event) => {
  assertSpaceAddresses()
  await changeSpace(event, 'reopen')
  return { reopened: true }
})
