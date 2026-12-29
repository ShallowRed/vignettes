import type { AccountProfile } from '#shared/access'
import type { Fetcher } from './http'

/** The signed-in account, or the one its person closed. */
export const accountApi = {
  read: (fetch: Fetcher) => fetch<AccountProfile>('/api/account'),
  close: (fetch: Fetcher) => fetch('/api/account/close', { method: 'POST' }),
  reopen: (fetch: Fetcher) => fetch('/api/account/reopen', { method: 'POST' }),
}
