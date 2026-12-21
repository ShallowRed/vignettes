import type { AccountRole, Role } from '#shared/access'
import { useInstanceStores, useStores } from './db'

/** The accounts of the instance. */
export function useAccountStore() {
  return useInstanceStores().accounts
}

/** The members of the current space and their roles. */
export function useMemberStore() {
  return useStores().members
}

/**
 * Writes the membership of an account in the current space as it logs in or
 * is invited, and returns the role it holds there: a member keeps its role,
 * and another account takes `role`. An empty login resolves to `anonymous`
 * (`resolveRole`), which no account holds: such an account joins as a viewer.
 */
export async function joinCurrentSpace(account: { id: number }, role: Role): Promise<AccountRole> {
  return await useMemberStore().join(account.id, role === 'anonymous' ? 'viewer' : role)
}
