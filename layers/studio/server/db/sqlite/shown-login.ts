import { sql } from 'drizzle-orm'
import { spaceMembers, users } from './schema.ts'

/** The handle under which a space shows an account (`shownMember`), for the order of a list. */
export const shownLogin = sql<string>`coalesce(${spaceMembers.invitedAs}, ${users.login})`
