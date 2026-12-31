import { DrizzleQueryError } from 'drizzle-orm'
import { AliasTakenError, NullCharacterError } from '../ports.ts'

/** What a driver tells of a failed query, among the fields that carry no value. */
interface DriverError extends Error {
  code?: string
  table?: string
  column?: string
  constraint?: string
}

/** The code of a text that PostgreSQL does not store, for its null character. */
const INVALID_BYTES = '22021'
/** The class of the errors on a value, whose message quotes it. */
const DATA_ERROR = /^22/

/** An error with another message, at the same place of the code. A stack holds a copy of the message of its error. */
function at(former: Error, message: string): Error {
  const error = new Error(message)
  error.stack = former.stack?.replace(former.message, () => message)
  return error
}

/** The error of a driver without the fields that quote the row or the parameters. */
function driverError(former: DriverError): Error {
  const { code, table, column, constraint } = former
  const message = DATA_ERROR.test(code ?? '') ? 'The database refuses a value' : former.message
  return Object.assign(at(former, message), { code, table, column, constraint })
}

/**
 * The error of a query without the values that it carried, for whoever logs
 * it: a value may be the text of a deck, the hash of a password or the address
 * of a person. The SQL stays, and so do the code and the constraint that the
 * database names. Any other error comes back as it is.
 */
export function withoutValues(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError))
    return error
  const cause = error.cause as DriverError | undefined
  if (cause?.code === INVALID_BYTES)
    return new NullCharacterError()
  return Object.assign(at(error, `Failed query: ${error.query}`), { cause: cause && driverError(cause) })
}

/** The code of an error of PostgreSQL, which drizzle wraps. */
export function codeOf(error: unknown): string | undefined {
  const { code, cause } = error as { code?: string, cause?: { code?: string } }
  return code ?? cause?.code
}

/** Whether a row names one that is gone. */
export function namesMissingRow(error: unknown): boolean {
  return codeOf(error) === '23503'
}

/** The error of a write of decks, or `AliasTakenError` when another deck has the alias. */
export function aliasRefusal(error: unknown): unknown {
  const { constraint } = (error as { cause?: DriverError }).cause ?? {}
  return codeOf(error) === '23505' && constraint === 'decks_space_alias_idx' ? new AliasTakenError() : error
}
