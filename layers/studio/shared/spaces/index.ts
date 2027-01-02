import type { AccountRole } from '../access/roles.ts'

/**
 * The space that the migration of the spaces created, which holds the decks an
 * instance had before. Its rooms and its files keep the names they had then, so
 * that an open tab keeps saving and no object of the bucket moves.
 */
export { FIRST_SPACE } from '@vignettes/core/deck'

/** The `data.reason` of a refusal in a space that the operator suspended. */
export const SPACE_SUSPENDED = 'space-suspended'

/** The `data.reason` of a refusal in a space that its owner closed. */
export const SPACE_CLOSING = 'space-closing'

/** How long a closed space or account reopens as it was, in days. */
export const CLOSING_DAYS = 30

/** How long the images of an erased space or of a deleted deck stay, in days: a restored backup may bring back the rows that cite them from that far. */
export const MEDIA_KEPT_DAYS = 10

const DAY_MS = 24 * 60 * 60 * 1000

/** The instance may erase what a person closed before this date. */
export function closedLongBefore(now: Date): Date {
  return new Date(now.getTime() - CLOSING_DAYS * DAY_MS)
}

/** The instance may erase the images of a space whose rows it erased before this date, and those of an open space released before it. */
export function erasedLongBefore(now: Date): Date {
  return new Date(now.getTime() - MEDIA_KEPT_DAYS * DAY_MS)
}

/** The day from which the instance may erase what a person closed at this date: until it does, the person reopens it. */
export function closingEnd(closedAt: Date): Date {
  return new Date(closedAt.getTime() + CLOSING_DAYS * DAY_MS)
}

/** What the space of a team holds at most, until the operator changes it: 300 decks, 500 MB of text and 1 GB of images. */
export const TEAM_LIMITS = { deckLimit: 300, textLimitBytes: 500 * 1024 ** 2, mediaLimitBytes: 1024 ** 3 }

/** What a personal space holds at most, until the operator changes it: 100 decks, 100 MB of text and 200 MB of images. */
export const PERSONAL_LIMITS = { deckLimit: 100, textLimitBytes: 100 * 1024 ** 2, mediaLimitBytes: 200 * 1024 ** 2 }

/** How many times its limit of images a space stores at most, the images of deleted decks included. */
export const MEDIA_STORED_FACTOR = 2

/** How many times its limit of texts a space holds at most with the snapshots of its drafts, which it takes after it refuses a publication. */
export const SNAPSHOT_TEXT_FACTOR = 2

/**
 * The kinds of a space: `personal`, where the account that created it is the
 * only owner and nobody else has a role above viewer, and `team`.
 */
export const SPACE_KINDS = ['personal', 'team'] as const
export type SpaceKind = typeof SPACE_KINDS[number]

/** The limits a space of this kind starts with. */
export function limitsOf(kind: SpaceKind) {
  return kind === 'personal' ? PERSONAL_LIMITS : TEAM_LIMITS
}

/** The roles a space of this kind gives to the accounts its owner invites, weakest first. */
export function memberRolesOf(kind: SpaceKind): readonly AccountRole[] {
  return kind === 'personal' ? ['viewer'] : ['viewer', 'editor', 'owner']
}

/** The most spaces an account creates, the closed ones included. */
export const MAX_SPACES_PER_ACCOUNT = 5

/** Why an account cannot create a space, as the `data.reason` of the refusal. */
export type OpeningRefusal = 'email-unverified' | 'too-many-spaces' | 'personal-space-exists'

/** What an account may still create. */
export interface SpaceOpening {
  /** Whether a provider verified an address of the account. */
  emailVerified: boolean
  /** Whether the account has its personal space. */
  hasPersonal: boolean
  /** Until when it may reopen its personal space, as an ISO date; null when it has none or an open one. */
  personalClosingUntil: string | null
  /** How many spaces it has created. */
  created: number
}

/** Why an account cannot create a space of this kind, or null. */
export function openingRefusal(kind: SpaceKind, { emailVerified, hasPersonal, created }: SpaceOpening): OpeningRefusal | null {
  if (!emailVerified)
    return 'email-unverified'
  if (created >= MAX_SPACES_PER_ACCOUNT)
    return 'too-many-spaces'
  return kind === 'personal' && hasPersonal ? 'personal-space-exists' : null
}

/** The most names a space has had once one of its owners changes its address: the first one and three changes. Each of them stays its own. */
export const MAX_SPACE_NAMES = 4

/** What a space holds of one of its limits: a number of decks, or a weight in bytes. */
export interface SpaceRoom {
  of: 'decks' | 'texts' | 'images'
  used: number
  limit: number
}

/** The `data.reason` of the refusal of a name that another space has, or has had. */
export const SPACE_NAME_TAKEN = 'space-name-taken'
/** The `data.reason` of the refusal of a name that no space takes. */
export const SPACE_NAME_INVALID = 'space-name-invalid'
/** The `data.reason` of the refusal of another name for a space that has had `MAX_SPACE_NAMES`. */
export const SPACE_NAME_LIMIT = 'space-name-limit'
/** The `data.reason` of the refusal of a role that a personal space gives to nobody. */
export const ROLE_NOT_IN_PERSONAL_SPACE = 'role-not-in-personal-space'

/** The `data.reason` of the refusal to take its only open owner from a space. */
export const LAST_OWNER = 'last-owner'

/** The `data.reason` of the refusal to close an account that leaves spaces without an open owner. */
export const SOLE_OWNER = 'sole-owner'
/** The `data.reason` of the refusal to close the first space of the instance. */
export const FIRST_SPACE_STAYS = 'first-space'

/** A weight as people read it, in megabytes or in gigabytes of 1024 megabytes: 200 MB, 1 GB. */
export function weightLabel(bytes: number, locale: string): string {
  const [unit, weight] = bytes < 1024 ** 3 ? ['megabyte', 1024 ** 2] as const : ['gigabyte', 1024 ** 3] as const
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: 1 }).format(bytes / weight)
}
