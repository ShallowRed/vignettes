import type { AccountRole, DeckGrant, PublicationStatus, TokenScope } from '#shared/access'
import type { CommentFrameKind, CommentStatus } from '#shared/comments'
import { PublicationStatusSchema } from '@vignettes/core/status'
import { DeckGrantSchema, RoleSchema } from '../../shared/access/roles.ts'
import { TokenScopeSchema } from '../../shared/access/tokens.ts'
import { CommentFrameKindSchema, CommentStatusSchema } from '../../shared/comments/schemas.ts'

/** How the adapters read the values they store: an invalid one fails closed. */

/** An invalid stored status fails closed. */
export function readStatus(value: string): PublicationStatus {
  const parsed = PublicationStatusSchema.safeParse(value)
  return parsed.success ? parsed.data : 'private'
}

/** An invalid stored grant degrades to view-only. */
export function readGrant(value: string): DeckGrant {
  const parsed = DeckGrantSchema.safeParse(value)
  return parsed.success ? parsed.data : 'viewer'
}

/**
 * The stored role of a membership. `anonymous` grants nothing and reads as no
 * membership (null); a role that fails validation degrades to the
 * least-privileged one.
 */
export function readRole(value: string): AccountRole | null {
  const parsed = RoleSchema.safeParse(value)
  if (!parsed.success)
    return 'viewer'
  return parsed.data === 'anonymous' ? null : parsed.data
}

/** An invalid stored token scope degrades to reading. */
export function readTokenScope(value: string): TokenScope {
  const parsed = TokenScopeSchema.safeParse(value)
  return parsed.success ? parsed.data : 'read'
}

/** An invalid stored comment thread status falls back to open. */
export function readCommentStatus(value: string): CommentStatus {
  const parsed = CommentStatusSchema.safeParse(value)
  return parsed.success ? parsed.data : 'open'
}

/** An invalid stored frame kind degrades to null. */
export function readCommentFrameKind(value: string | null): CommentFrameKind | null {
  if (value === null)
    return null
  const parsed = CommentFrameKindSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
