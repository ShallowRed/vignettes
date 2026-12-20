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
 * is invited, and returns the role it holds there. A created account takes
 * `role`, which replaces the membership that a trigger of the migration may
 * have written; an existing account keeps the role it holds, and takes `role`
 * when it is not a member. An empty login resolves to `anonymous`
 * (`resolveRole`), which no account holds: such an account joins as a viewer.
 */
export async function joinCurrentSpace(account: { id: number, created: boolean }, role: Role): Promise<AccountRole> {
  const held = role === 'anonymous' ? 'viewer' : role
  const members = useMemberStore()
  if (!account.created)
    return await members.join(account.id, held)
  await members.setRole(account.id, held)
  return held
}
