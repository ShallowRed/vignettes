import type { DatabaseConfig } from '../../layers/studio/server/db/config.ts'
import type { Database } from '../../layers/studio/server/db/open.ts'
import type { Space } from '../../layers/studio/server/db/ports.ts'
import process from 'node:process'
import { describeDatabase, readDatabaseConfig } from '../../layers/studio/server/db/config.ts'
import { openDatabaseFile } from '../../layers/studio/server/db/open.ts'
import { ErasedSpaceError, SpaceNameTakenError } from '../../layers/studio/server/db/ports.ts'

/**
 * The database a script opens: the one the environment names, as for the
 * server, or the SQLite file that `--db=<path>` gives.
 */
export function scriptDatabaseConfig(args: string[], env: Record<string, string | undefined> = process.env): DatabaseConfig {
  const file = args.find(a => a.startsWith('--db='))?.slice(5)
  return readDatabaseConfig(file ? { ...env, NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DB_PATH: file } : env)
}

/** Why a command does nothing, in the sentence the operator reads. */
export class Refusal extends Error {}

/** The error of the database under the one of a query, which prints its parameters, texts and logins included. */
function causeOf(error: unknown): unknown {
  const { cause } = error as { cause?: unknown }
  return cause instanceof Error ? cause : error
}

function messageOf(error: unknown): string {
  if (error instanceof Refusal)
    return error.message
  if (error instanceof ErasedSpaceError)
    return 'Cet espace est effacé.'
  if (error instanceof SpaceNameTakenError)
    return 'Un autre espace porte ou a porté ce nom.'
  const unexpected = causeOf(error)
  return unexpected instanceof Error ? unexpected.stack ?? unexpected.message : String(unexpected)
}

/** Opens the database of the environment, once it has the migrations of this version. */
async function openForCommand(): Promise<{ database: Database, place: string }> {
  let database: Database | undefined
  try {
    const config = scriptDatabaseConfig([])
    const place = describeDatabase(config)
    database = await openDatabaseFile(config, { readonly: false })
    if ((await database.pendingMigrations()).length > 0)
      throw new Refusal(`${place} attend des migrations, que le serveur de cette version applique à son démarrage : lancer la commande avec la version du serveur en marche.`)
    return { database, place }
  }
  catch (error) {
    await database?.close()
    if (error instanceof Refusal)
      throw error
    // Node gives a refused connection an empty message, and its code.
    const { message, code } = causeOf(error) as NodeJS.ErrnoException
    throw new Refusal(`La base ne s'ouvre pas : ${message || code}`)
  }
}

/**
 * Runs a command of the operator on the database of the environment, which it
 * names in `place`, and closes it. An error ends the script with the code 1. It
 * refuses a database that lacks a migration of this version, and applies none; one
 * that has later ones is that of a server gone back a version
 * (docs/decisions/0044-a-migration-that-removes-ships-in-its-own-version.md).
 */
export async function withDatabase(work: (database: Database, place: string) => Promise<void>): Promise<void> {
  let database: Database | undefined
  try {
    const opened = await openForCommand()
    database = opened.database
    await work(database, opened.place)
  }
  catch (error) {
    console.error(messageOf(error))
    process.exitCode = 1
  }
  finally {
    await database?.close()
  }
}

/** The space that has, or has had, this name; refuses a name without one, and an erased space. */
export async function namedSpace({ instance: { spaces } }: Database, name: string, place: string): Promise<Space> {
  const space = await spaces.bySlug(name)
  if (!space)
    throw new Refusal(`Aucun espace ne porte le nom ${name} dans ${place}.`)
  if ((await spaces.state(space.id)).erased)
    throw new Refusal(`L'espace ${name} est effacé.`)
  return space
}
