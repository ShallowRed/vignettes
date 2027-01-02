import type { Author } from '../presentations/authors'
import type { SpaceKind, SpaceRoom } from '../spaces/index'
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
  /** Invited, and shown by the handle of the invitation: the person has not opened the space, or has never logged in. */
  invited?: boolean
}

/** An account as the members page lists it. */
export interface AccountSummary extends Omit<UserAccount, 'lastLoginAt'> {
  /** Absent with the space addresses, where the last login belongs to the account in every space. */
  lastLoginAt?: Date
  /** Personal tokens neither revoked nor expired; absent with the space addresses, where they act in every space. */
  activeTokens?: number
}

/** The answer to an invitation: the account it names, and whether it joined the space or was a member already. */
export type InvitationResult = AccountSummary & { joined: boolean }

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
  /** The address the provider verified, null without one; absent when this login did not read it. */
  email?: string | null
}

/** An account of the instance, without the role it holds in a space. */
export type Account = Omit<UserAccount, 'role'>

/** A space an account is a member of, and the role it holds there. */
export interface AccountSpace {
  id: number
  slug: string
  name: string
  kind: SpaceKind
  role: AccountRole
  /** Whether the space is suspended (`Space.suspension`), and answers nobody. */
  suspended: boolean
  /** Until when an owner may reopen the space, as an ISO date: closed, it answers nobody. Null for an open space. */
  closingUntil: string | null
  /** The person was invited, or got a share, and has not opened the space yet. */
  invited: boolean
}

/** An account as its own page shows it. */
export interface AccountProfile {
  provider: string
  login: string
  name: string | null
  avatarUrl: string | null
  /** The address its provider verified. */
  email: string | null
  /**
   * Its spaces, by id: whether it is the only open owner of each, whether
   * a person closed the space itself, which stays closed when the account
   * reopens, whether its owners have changed its address as often as they may,
   * and, for an account that writes in it, what it holds of each of its limits.
   */
  spaces: (AccountSpace & { soleOwner: boolean, closedItself: boolean, addressFixed: boolean, room: SpaceRoom[] })[]
}

/**
 * `AccountStore` port: the accounts of the instance, their identities and
 * their sessions. The role of an account belongs to each space it joins
 * ({@link MemberStore}).
 */
export interface AccountStore {
  /**
   * Record a login for a provider identity. A new identity gets a minted
   * internal id, which sessions and grants reference. Returns that id.
   *
   * With `firstIsOwner`, the first account of the instance becomes an owner of
   * the first space in the transaction that creates it. SQLite runs that
   * transaction alone; under PostgreSQL in READ COMMITTED, two first logins at
   * the same time may each count no other account, and both become owners.
   *
   * With `claimInvited` (set by the handler only when the provider vouches for
   * the handle: a verified email, or the provider-issued username), a first login
   * may claim a pre-provisioned invited account whose login matches: the
   * placeholder identity becomes the real one and every grant already attached
   * to the account applies.
   */
  upsertOAuthLogin: (identity: OAuthIdentity, opts?: { claimInvited?: boolean, firstIsOwner?: boolean }) => Promise<{ id: number }>
  /**
   * Pre-provision an account by its provider handle (Google email or GitHub
   * username) so it can be granted access before its first login. Idempotent:
   * an existing account (invited or real) for this handle is returned untouched.
   */
  invite: (identity: { provider: 'github' | 'google', handle: string }) => Promise<Account>
  /** Id-keyed variant for synthetic accounts (dev-login) whose internal id is fixed. */
  upsertOnLogin: (profile: UserProfile) => Promise<void>
  /**
   * The login and the session version of an account, for checking a session
   * against its row, why the operator suspended it, null for an open one, and
   * when the person closed it. A session of another version is ended.
   */
  getAccount: (id: number) => Promise<{ login: string, sessionVersion: number, suspension: string | null, closing: Date | null } | null>
  /**
   * What the page of an account shows of it, its spaces included; null for an
   * unknown id.
   */
  profile: (id: number) => Promise<AccountProfile | null>
  /**
   * Closes an account and its personal space with it. Throws `SuspendedSpaceError`
   * when its personal space, or a team it alone owns, is suspended, and
   * `SoleOwnerError` when it is the only open owner of the space of a team.
   */
  close: (id: number) => Promise<void>
  /**
   * Opens again an account that its person closed, and returns false when the
   * instance erased it. A personal space closed on its own stays closed, for the
   * whole `CLOSING_DAYS` again.
   */
  reopen: (id: number) => Promise<boolean>
  /**
   * Suspends an account for a reason, or opens it again with null: the end of a
   * suspension gives its person the whole `CLOSING_DAYS` again to reopen the
   * account and the closed spaces it owns.
   */
  setSuspension: (id: number, reason: string | null) => Promise<void>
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
  /**
   * Adds an invited account when it is not a member, with a viewer grant on a
   * top-level folder when there is one, and tells whether it joined: a member
   * keeps its role and its grants. The space shows the account by `invitedAs`
   * until `visit`; null shows its name at once. Throws `FolderMissingError`.
   */
  invite: (invitation: { userId: number, role: AccountRole, invitedAs: string | null, folder?: string, grantedBy: Author }) => Promise<boolean>
  /** Records that the account opened the space, which then shows its name. */
  visit: (userId: number) => Promise<void>
  /**
   * Sets the role of the account, which becomes a member when it is not one.
   * Throws `LastOwnerError` when it would leave the space without an open owner.
   */
  setRole: (userId: number, role: AccountRole) => Promise<void>
  /**
   * Takes the account out of the space with its grants on the decks and folders
   * of the space; the account, its tokens and its other spaces stay. Throws
   * `LastOwnerError` for the only open owner of the space.
   */
  leave: (userId: number) => Promise<void>
}
