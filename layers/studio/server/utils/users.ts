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

/** Whether an account is a member of the current space. */
export async function isMember(id: number): Promise<boolean> {
  return await useMemberStore().roleOf(id) !== null
}

/**
 * 404 for the id of an account that is not a member of the current space, the
 * answer of an id that names no account: an owner who tries the ids learns
 * nothing of the accounts of the instance.
 */
export async function assertMember(id: number): Promise<void> {
  if (!await isMember(id))
    throw createError({ statusCode: 404, statusMessage: 'Unknown user' })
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
