import { assertSpaceAddresses, changeSpace } from '../../../utils/space-lifecycle'

/** POST /api/spaces/:id/reopen: an owner opens a closed space again, as it was. An instance that stopped creating spaces still answers it. */
export default defineEventHandler(async (event) => {
  assertSpaceAddresses()
  await changeSpace(event, 'reopen')
  return { reopened: true }
})
