import type { AccountProfile } from '#shared/access'
import { closingEnd } from '#shared/spaces'
import { accountOf } from '../../utils/actor'
import { assertSpaceAddresses } from '../../utils/space-lifecycle'
import { useAccountStore } from '../../utils/users'

/** GET /api/account: the account of the session, open or closed by its person, and its spaces. */
export default defineEventHandler(async (event): Promise<Omit<AccountProfile, 'closing'> & { closingUntil: string | null }> => {
  assertSpaceAddresses()
  const { id } = await accountOf(event)
  const { closing, ...profile } = (await useAccountStore().profile(id))!
  return { ...profile, closingUntil: closing && closingEnd(closing).toISOString() }
})
