/**
 * A deadlock, or a row added meanwhile that names a deleted one: PostgreSQL
 * stops one of two transactions, which succeeds once the other has ended.
 */
const STOPPED_BY_ANOTHER = ['40P01', '23503']

/** The code of an error of PostgreSQL, which drizzle wraps. */
function codeOf(error: unknown): string | undefined {
  const { code, cause } = error as { code?: string, cause?: { code?: string } }
  return code ?? cause?.code
}

/** Whether a row names one that is gone. */
export function namesMissingRow(error: unknown): boolean {
  return codeOf(error) === '23503'
}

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
