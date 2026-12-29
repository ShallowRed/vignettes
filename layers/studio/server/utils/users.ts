import type { AccountRole, AccountSummary, Role, UserAccount } from '#shared/access'
import { isPrivileged } from '#shared/access'
import { FIRST_SPACE, memberRolesOf, ROLE_NOT_IN_PERSONAL_SPACE } from '#shared/spaces'
import { serverConfig } from './config'
import { useInstanceStores, useStores } from './db'
import { currentSpace, withSpace } from './space'

/** The accounts of the instance. */
export function useAccountStore() {
  return useInstanceStores().accounts
}

/** The members of the current space and their roles. */
export function useMemberStore() {
  return useStores().members
}

/**
 * A member as the routes of its space give it: with the space addresses,
 * without its last login, which belongs to the account in every space.
 */
export function accountSummary({ lastLoginAt, ...account }: UserAccount): AccountSummary {
  return serverConfig().spaceAddresses ? account : { ...account, lastLoginAt }
}

/** Whether an account is a member of the current space. */
export async function isMember(id: number): Promise<boolean> {
  return await useMemberStore().roleOf(id) !== null
}

/**
 * The role of a member of the current space. 404 for the id of an account that
 * is not a member, the answer of an id that names no account: an owner who tries
 * the ids learns nothing of the accounts of the instance.
 */
export async function assertMember(id: number): Promise<AccountRole> {
  const role = await useMemberStore().roleOf(id)
  if (role === null)
    throw createError({ statusCode: 404, statusMessage: 'Unknown user' })
  return role
}

/** 400 for a role that the current space gives to no account but the one that created it (`memberRolesOf`). */
export async function assertMemberRole(role: AccountRole): Promise<void> {
  if (!memberRolesOf(await useInstanceStores().spaces.kind(currentSpace())).includes(role))
    throw createError({ statusCode: 400, statusMessage: 'A personal space has no other owner or editor', data: { reason: ROLE_NOT_IN_PERSONAL_SPACE } })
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
 * `role` makes it a member of the first space only when the role map gives it
 * `owner` or `editor`, and a member of the first space keeps its role, as the
 * first account of a new instance, which `upsertOAuthLogin` makes its owner.
 */
export async function joinAtLogin(account: { id: number }, role: Role): Promise<Role> {
  if (!serverConfig().spaceAddresses)
    return await joinCurrentSpace(account, role)
  return await withSpace(FIRST_SPACE, async () => isPrivileged(role)
    ? await joinCurrentSpace(account, role)
    : await useMemberStore().roleOf(account.id) ?? 'anonymous')
}
