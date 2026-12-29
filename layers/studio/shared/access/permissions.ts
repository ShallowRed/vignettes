import type { DeckGrant } from './roles'
import { isDeckSlug } from '@vignettes/core/deck'
import { z } from 'zod'
import { GitHubHandleSchema, GoogleHandleSchema, ProviderHandleSchema } from './handles'
import { AccountRoleSchema, DeckGrantSchema } from './roles'

/**
 * Sharing wire contracts (client ⇄ admin permission endpoints). A grant escalates
 * one user on one scope; the scope is either a single deck or a whole project
 * (a project grant is a master key over every deck in the project).
 */

/** What a grant applies to: one deck, or a whole project. */
export interface PermissionScope {
  kind: 'deck' | 'project'
  slug: string
}

/** A grant row as listed by the sharing panels (the UI-facing subset). */
export interface GrantSummary {
  userId: number
  login: string
  role: DeckGrant
  /** Invited: the person has not opened the space, or has never logged in. */
  invited?: boolean
  /** ISO date after which the grant no longer resolves; null/absent = permanent. */
  expiresAt?: string | null
}

/** The body of a grant write: its role, and an expiry in the future or none (permanent). */
export const GrantBodySchema = z.object({
  role: DeckGrantSchema,
  expiresAt: z.string().datetime().nullable().optional().refine(v => v == null || new Date(v) > new Date(), 'expiresAt must be in the future'),
}).strict()

/** A grant to an account named by its provider handle, invited when it is not a member of the space. */
export const HandleGrantBodySchema = GrantBodySchema.extend({ account: ProviderHandleSchema }).strict()
export type HandleGrantBody = z.infer<typeof HandleGrantBodySchema>

const InvitationTerms = z.object({ role: AccountRoleSchema.default('viewer'), folder: z.string().refine(isDeckSlug).optional() })
/**
 * The body of `POST /api/admin/users/invite`: a person by their handle, the role
 * they get, and a top-level folder to read, for a viewer: the other roles open
 * every deck.
 */
export const InvitationSchema = z.discriminatedUnion('provider', [GoogleHandleSchema.merge(InvitationTerms).strict(), GitHubHandleSchema.merge(InvitationTerms).strict()])
  .refine(({ role, folder }) => folder === undefined || role === 'viewer')
export type Invitation = z.input<typeof InvitationSchema>
