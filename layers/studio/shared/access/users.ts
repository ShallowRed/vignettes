import type { AccountRole, Role } from './roles'

/**
 * The accounts of the instance and their roles in a space. The database is the
 * role's source of truth; the env login map only seeds new accounts (see
 * resolve-role).
 */

export interface UserProfile {
  id: number
  login: string
  name?: string | null
  avatarUrl?: string | null
}

export interface UserAccount extends UserProfile {
  role: Role
  lastLoginAt: Date
  /** Pre-provisioned by invitation, not logged in yet (identity unclaimed). */
  invited?: boolean
}

/** An account as the accounts page lists it. */
export interface AccountSummary extends Omit<UserAccount, 'lastLoginAt'> {
  /** Absent with the space addresses, where the last login belongs to the account in every space. */
  lastLoginAt?: Date
  /** Personal tokens neither revoked nor expired; absent with the space addresses, where they act in every space. */
  activeTokens?: number
}

/**
 * External OAuth identity. `providerId` stays a string: Google subs are ~21
 * digits and would silently lose precision as a JS number.
 */
export interface OAuthIdentity {
  provider: 'github' | 'google'
  providerId: string
  login: string
  name?: string | null
  avatarUrl?: string | null
}

/** An account of the instance, without the role it holds in a space. */
export type Account = Omit<UserAccount, 'role'>

/** A space an account is a member of, and the role it holds there. */
export interface AccountSpace {
  id: number
  slug: string
  name: string
  role: AccountRole
}

/**
 * `AccountStore` port: the accounts of the instance, their identities and
 * their sessions. The role of an account belongs to each space it joins
 * ({@link MemberStore}).
 */
export interface AccountStore {
  /**
   * Record a login for a provider identity. A new identity gets a minted
   * internal id, which sessions and grants reference. Returns that id, whether
   * the login created the account, and whether the created account is the
   * first of the instance, counted in the transaction of its insertion. SQLite
   * runs that transaction alone; under PostgreSQL in READ COMMITTED, two first
   * logins at the same time may each count no other account and both be first.
   *
   * With `claimInvited` (set by the handler only when the provider vouches for
   * the handle: a verified email, or the provider-issued username), a first login
   * may claim a pre-provisioned invited account whose login matches: the
   * placeholder identity becomes the real one and every grant already attached
   * to the account applies.
   */
  upsertOAuthLogin: (identity: OAuthIdentity, opts?: { claimInvited?: boolean }) => Promise<{ id: number, created: boolean, first: boolean }>
  /**
   * Pre-provision an account by its provider handle (Google email or GitHub
   * username) so it can be granted access before its first login. Idempotent:
   * an existing account (invited or real) for this handle is returned untouched.
   */
  invite: (identity: { provider: 'github' | 'google', handle: string }) => Promise<Account & { created: boolean }>
  /** Id-keyed variant for synthetic accounts (dev-login) whose internal id is fixed. */
  upsertOnLogin: (profile: UserProfile) => Promise<{ created: boolean }>
  /**
   * The login and the session version of an account, for checking a session
   * against its row. A session of another version is ended.
   */
  getAccount: (id: number) => Promise<{ login: string, sessionVersion: number } | null>
  /** Raise the session version, which ends every session of the account. */
  endSessions: (id: number) => Promise<void>
  /**
   * Delete an account in one transaction: in each space, its memberships and
   * grants, and its identity from the comments; then its personal access
   * tokens and the account. The deletion is permanent: the next login with the
   * same identity starts a fresh account with no access.
   * Returns false when the id is unknown.
   */
  remove: (id: number) => Promise<boolean>
  /** The spaces the account is a member of, by id. */
  spaces: (id: number) => Promise<AccountSpace[]>
}

/**
 * `MemberStore` port: the accounts that joined a space, and the role each holds
 * there. A membership whose stored role is `anonymous` grants nothing: it
 * reads as no membership.
 */
export interface MemberStore {
  /** The role of the account in the space; null when it is not a member. */
  roleOf: (userId: number) => Promise<AccountRole | null>
  /** The members of the space, by login. */
  list: () => Promise<UserAccount[]>
  /** Adds the account with `role` when it is not a member; returns the role it holds. */
  join: (userId: number, role: AccountRole) => Promise<AccountRole>
  /** Sets the role of the account, which becomes a member when it is not one. */
  setRole: (userId: number, role: AccountRole) => Promise<void>
  /**
   * Takes the account out of the space with its grants on the decks and folders
   * of the space; the account, its tokens and its other spaces stay.
   */
  leave: (userId: number) => Promise<void>
}
