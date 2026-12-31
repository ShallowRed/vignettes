import { AliasTakenError } from '../ports.ts'

/** The error of a write of decks, or `AliasTakenError` when another deck has the alias. */
export function aliasRefusal(error: unknown): unknown {
  const { code, message } = error as { code?: string, message?: string }
  return code === 'SQLITE_CONSTRAINT_UNIQUE' && message?.endsWith('decks.alias') ? new AliasTakenError() : error
}
