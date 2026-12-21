import type { AccountRole, Role } from '#shared/access'
import { isPrivileged } from '#shared/access'
import { FIRST_SPACE } from '#shared/spaces'
import { serverConfig } from './config'
import { useInstanceStores, useStores } from './db'
import { withSpace } from './space'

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

/** `joinCurrentSpace` in the first space, whatever space the address names: the sessions of the tools of the instance. */
export async function joinFirstSpace(account: { id: number }, role: Role): Promise<AccountRole> {
  return await withSpace(FIRST_SPACE, () => joinCurrentSpace(account, role))
}

/**
 * The membership a login writes, and the role it gives in the first space.
 * Without the space addresses, the account joins the space with `role`
 * (`joinCurrentSpace`). With them, a login creates an account without a space:
 * `role` makes it a member of the first space only when it is `owner` or
 * `editor`, from the role map or as the first account of a new instance, and a
 * member of the first space keeps its role.
 */
export async function joinAtLogin(account: { id: number }, role: Role): Promise<Role> {
  if (!serverConfig().spaceAddresses)
    return await joinCurrentSpace(account, role)
  return await withSpace(FIRST_SPACE, async () => isPrivileged(role)
    ? await joinCurrentSpace(account, role)
    : await useMemberStore().roleOf(account.id) ?? 'anonymous')
}
