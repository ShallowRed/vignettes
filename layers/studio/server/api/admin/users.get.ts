import type { AccountSummary } from '#shared/access'
import { assertOwner } from '../../utils/access'
import { serverConfig } from '../../utils/config'
import { useTokenStore } from '../../utils/personal-token'
import { useMemberStore } from '../../utils/users'

/**
 * GET /api/admin/users: every member of the space and its role there (owner
 * only), with its last login and its active tokens on an instance without the
 * space addresses: with them, those belong to the account in every space.
 */
export default defineEventHandler(async (event): Promise<AccountSummary[]> => {
  await assertOwner(event)
  if (serverConfig().spaceAddresses)
    return (await useMemberStore().list()).map(({ lastLoginAt: _, ...account }) => account)
  const [accounts, activeTokens] = await Promise.all([useMemberStore().list(), useTokenStore().activeCounts(new Date())])
  return accounts.map(account => ({ ...account, activeTokens: activeTokens.get(account.id) ?? 0 }))
})
