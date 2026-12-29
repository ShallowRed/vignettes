import { useQueryCache } from '@pinia/colada'
import { accountKeys, spaceKeys } from '../queries/keys'
import { refetchAfterWrite } from '../queries/refetch'
import { useAppSession } from './useAppSession'

/** Reads the account, its spaces and the session of the header again, after a change that a person makes to them. */
export function useAccountRefresh() {
  const queryCache = useQueryCache()
  const { refresh } = useAppSession()
  return () => Promise.all([refetchAfterWrite(queryCache, accountKeys.all, spaceKeys.opening), refresh()])
}
