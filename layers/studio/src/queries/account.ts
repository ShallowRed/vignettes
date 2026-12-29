import type { Fetcher } from '../api/http'
import { accountApi } from '../api'
import { accountKeys } from './keys'
import { throughPayload } from './payload'

/** Declarative query options for the account of the session and its spaces. */
export function accountQuery(fetch: Fetcher) {
  return {
    key: accountKeys.all,
    query: () => throughPayload(accountApi.read(fetch)),
    ssrCatchError: true,
  }
}
