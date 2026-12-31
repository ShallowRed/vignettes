import type { AccountSpace } from './users'
import { z } from 'zod'

/**
 * Actor roles. `anonymous` models a visitor without a session, and an account
 * that is not a member of the space, as a real matrix row; `viewer` is a member
 * with the same read rights as anonymous (product decision).
 */
export const RoleSchema = z.enum(['owner', 'editor', 'viewer', 'anonymous'])
export type Role = z.infer<typeof RoleSchema>

/** The roles an account holds; `anonymous` is the absence of one. */
export const AccountRoleSchema = RoleSchema.exclude(['anonymous'])
export type AccountRole = z.infer<typeof AccountRoleSchema>
/** Weakest first, the order of the role pickers. */
export const ACCOUNT_ROLES: readonly AccountRole[] = [...AccountRoleSchema.options].reverse()

/** Roles allowed to see drafts/private decks, edit, and reach the admin area. */
export function isPrivileged(role: Role): boolean {
  return role === 'owner' || role === 'editor'
}

/** A grant escalating a user beyond their global role, on one deck or a whole project. */
export const DeckGrantSchema = z.enum(['editor', 'viewer'])
export type DeckGrant = z.infer<typeof DeckGrantSchema>

/** Higher wins when a user holds grants from several scopes (deck + its project). */
const GRANT_RANK: Record<DeckGrant, number> = { viewer: 1, editor: 2 }

/**
 * The strongest of two grants (or `undefined` when neither is set). Used to fold a
 * per-deck grant with the grant a user holds on the deck's project — a project grant
 * is a master key that opens every deck in the project, so the stronger scope wins.
 */
export function strongerGrant(a?: DeckGrant, b?: DeckGrant): DeckGrant | undefined {
  if (!a)
    return b
  if (!b)
    return a
  return GRANT_RANK[a] >= GRANT_RANK[b] ? a : b
}

/** The UI-facing session: identity for display + resolved runtime `role` for gating. */
export interface AppSession {
  loggedIn: boolean
  role: Role
  user: { login?: string, name?: string, avatar?: string } | null
  /**
   * With the space addresses, the space the header names, where `role` applies:
   * the one of the address, or on a page without a space the last space of the account.
   * A person who is not a member of a space that does not publish reads the name
   * of the address as its title, and no kind.
   */
  space?: Pick<AccountSpace, 'id' | 'slug' | 'name'> & Partial<Pick<AccountSpace, 'kind'>>
  /** Whether an account may create a space on this instance (`NUXT_SPACE_SIGNUP`). */
  opensSpaces?: boolean
  /** How many days the backups keep what the instance erased; absent on an instance that erases nothing. */
  backupRetentionDays?: number
  /**
   * Whether the space of the address publishes (`Space.publishes`); absent on a
   * page of the instance, and for a role that does not set the access of a deck.
   */
  publishes?: boolean
  /** The spaces the account is a member of, by id; absent without the space addresses. */
  spaces?: AccountSpace[]
  /** Why the operator suspended the account of the session, which then acts as a visitor. */
  suspension?: string
  /** The person of the session closed its account, and acts as a visitor: until when they may reopen it. */
  closingUntil?: string
}

/** Whether a page belongs to no space and its account to none but the ones that invite it, on an instance with the space addresses. */
export function outsideSpaces(session: AppSession | null): boolean {
  return Boolean(session?.spaces?.every(space => space.invited)) && !session?.space
}
