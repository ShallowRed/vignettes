import type { AccountProfile } from '#shared/access'
import { accountOf } from '../../utils/actor'
import { assertSpaceAddresses } from '../../utils/space-lifecycle'
import { useAccountStore } from '../../utils/users'

/** GET /api/account: the account of the session, open or closed by its person, and its spaces. */
export default defineEventHandler(async (event): Promise<AccountProfile> => {
  assertSpaceAddresses()
  const { id } = await accountOf(event)
  return (await useAccountStore().profile(id))!
})
