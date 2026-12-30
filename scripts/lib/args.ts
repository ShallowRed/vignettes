import type { ParseArgsConfig } from 'node:util'
import process from 'node:process'
import { parseArgs } from 'node:util'

/** The names and the options of a command; an option it does not have ends it with the code 2. */
export function readArgs<T extends NonNullable<ParseArgsConfig['options']>>(options: T) {
  try {
    return parseArgs({ allowPositionals: true, options })
  }
  catch (error) {
    console.error((error as Error).message)
    process.exit(2)
  }
}
