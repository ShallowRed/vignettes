import type { AccountRole, AccountSummary, Invitation, InvitationResult } from '#shared/access'
import type { Fetcher } from './http'

/** Known identities and their runtime role (owner only). */
export const usersApi = {
  list: (fetch: Fetcher) => fetch<AccountSummary[]>('/api/admin/users'),
  /** Makes a person a member by their provider handle, so that they can be granted access now. */
  invite: (fetch: Fetcher, invitation: Invitation) =>
    fetch<InvitationResult>('/api/admin/users/invite', { method: 'POST', body: invitation }),
  setRole: (fetch: Fetcher, id: number, role: AccountRole) =>
    fetch(`/api/admin/users/${id}`, { method: 'PATCH', body: { role } }),
  /** Revokes every active personal token of the account. */
  revokeTokens: (fetch: Fetcher, id: number) =>
    fetch<{ revoked: number }>(`/api/admin/users/${id}/tokens`, { method: 'DELETE' }),
  /** Permanent: removes the account and every grant it holds. */
  remove: (fetch: Fetcher, id: number) =>
    fetch(`/api/admin/users/${id}`, { method: 'DELETE' }),
}
