import { codeOf } from './query-errors.ts'

/**
 * A deadlock, or a row added meanwhile that names a deleted one: PostgreSQL
 * stops one of two transactions, which succeeds once the other has ended.
 */
const STOPPED_BY_ANOTHER = ['40P01', '23503']

/** Runs a transaction, and once more when another one stopped it. */
export async function retryOnce<T>(transaction: () => Promise<T>): Promise<T> {
  try {
    return await transaction()
  }
  catch (error) {
    if (!STOPPED_BY_ANOTHER.includes(codeOf(error) ?? ''))
      throw error
    return await transaction()
  }
}
