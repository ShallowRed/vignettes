import { assertSpaceAddresses, reopenAccount } from '../../utils/space-lifecycle'

/** POST /api/account/reopen: opens again the account of the session, which its person closed. */
export default defineEventHandler(async (event) => {
  assertSpaceAddresses()
  await reopenAccount(event)
  return { reopened: true }
})
