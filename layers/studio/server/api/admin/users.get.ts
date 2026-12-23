import type { AccountSummary } from '#shared/access'
import { assertOwner } from '../../utils/access'
import { serverConfig } from '../../utils/config'
import { useTokenStore } from '../../utils/personal-token'
import { accountSummary, useMemberStore } from '../../utils/users'

/**
 * GET /api/admin/users: every member of the space and its role there (owner
 * only), with its last login and its active tokens on an instance without the
 * space addresses: with them, those belong to the account in every space.
 */
export default defineEventHandler(async (event): Promise<AccountSummary[]> => {
  await assertOwner(event)
  const accounts = (await useMemberStore().list()).map(accountSummary)
  if (serverConfig().spaceAddresses)
    return accounts
  const activeTokens = await useTokenStore().activeCounts(new Date())
  return accounts.map(account => ({ ...account, activeTokens: activeTokens.get(account.id) ?? 0 }))
})
