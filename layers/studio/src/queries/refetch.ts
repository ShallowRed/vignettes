import type { EntryKey, useQueryCache } from '@pinia/colada'

/**
 * Refetches the queries that a write changed, and waits for their answers. A
 * query that fails keeps its error, and the write stays a success.
 */
export function refetchAfterWrite(queryCache: ReturnType<typeof useQueryCache>, ...keys: EntryKey[]) {
  return Promise.allSettled(keys.map(key => queryCache.invalidateQueries({ key })))
}
