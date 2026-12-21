import type { Database } from '../db/open'
import type { InstanceStores, SpaceStores } from '../db/ports'
import { openDatabase, singleSpace } from '../db/open'
import { serverConfig } from './config'
import { currentSpace } from './space'

let opening: Promise<Database> | undefined
let database: Database | undefined
let space: number | undefined

/**
 * The checks before the server serves a migrated database: each table of a
 * space has forced row security, and the database holds a single space, whose
 * id this returns.
 */
async function checkDatabase(db: Database): Promise<number> {
  const unforced = await db.unforcedTables()
  if (unforced.length > 0)
    throw new Error(`Row security is not enabled and forced on ${unforced.join(', ')}: the rows of a space would be open to the others.`)
  return singleSpace(db)
}

/**
 * Opens the server's database, applies its schema migrations, checks it and
 * applies its data migrations, once.
 * The boot plugin starts it and holds every request until it resolves; a code
 * path that reaches the stores outside a request, such as a websocket upgrade or
 * another plugin, awaits it first. `serverConfig().database` names the
 * database: a PostgreSQL server, or a PGlite directory or a SQLite file under
 * `.data/`, a volume in production, so the image stays immutable while the data
 * survives redeploys.
 */
export async function databaseReady(): Promise<void> {
  opening ??= (async () => {
    const db = await openDatabase(serverConfig().database)
    try {
      await db.migrateSchema()
      space = await checkDatabase(db)
      await db.migrateData()
    }
    catch (error) {
      await db.close()
      throw error
    }
    database = db
    return db
  })()
  await opening
}

function readyDatabase(): { database: Database, space: number } {
  if (!database || space === undefined)
    throw new Error('The database is not ready: await databaseReady() before reaching the stores.')
  return { database, space }
}

/** The single space of the server's database, read by the checks at boot. */
export function servedSpace(): number {
  return readyDatabase().space
}

/**
 * The stores of the current space (`server/utils/space.ts`): the one way the
 * server reads and writes rows. Throws outside a space.
 */
export function useStores(): SpaceStores {
  return readyDatabase().database.inSpace(currentSpace())
}

/** The stores of the instance: the accounts, their tokens and the spaces. */
export function useInstanceStores(): InstanceStores {
  return readyDatabase().database.instance
}

/** Closes the server's database; the next `databaseReady()` opens it again. */
export async function closeDatabase(): Promise<void> {
  const current = opening
  opening = undefined
  database = undefined
  space = undefined
  const db = await current?.catch(() => undefined)
  await db?.close()
}
