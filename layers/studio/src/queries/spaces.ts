import type { Fetcher } from '../api/http'
import { spacesApi } from '../api'
import { spaceKeys } from './keys'
import { throughPayload } from './payload'

/** Declarative query options for what the signed-in account may still create. */
export function spaceOpeningQuery(fetch: Fetcher) {
  return {
    key: spaceKeys.opening,
    query: () => throughPayload(spacesApi.opening(fetch)),
    ssrCatchError: true,
  }
}
