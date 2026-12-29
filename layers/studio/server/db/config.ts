/**
 * Which database the server and the scripts open. `NUXT_DATABASE_DRIVER` names
 * it: `postgres`, the server of `NUXT_DATABASE_URL`, or `sqlite`, the SQLite
 * file. Without it, a PostgreSQL server when `NUXT_DATABASE_URL` names one, PGlite
 * in a local directory otherwise.
 */
export type DatabaseConfig
  = | { driver: 'postgres', url: string }
    | { driver: 'pglite', dir: string }
    | { driver: 'sqlite', path: string }

/** The SQLite file of a checkout that has not set `NUXT_DB_PATH`. */
export const DEFAULT_SQLITE_PATH = '.data/slides.db'

/** The database settings, read from the environment the caller passes. */
export function readDatabaseConfig(env: Record<string, string | undefined>): DatabaseConfig {
  const driver = env.NUXT_DATABASE_DRIVER?.trim()
  if (driver === 'sqlite')
    return { driver, path: env.NUXT_DB_PATH || DEFAULT_SQLITE_PATH }
  if (driver && driver !== 'postgres')
    throw new Error(`NUXT_DATABASE_DRIVER accepts "postgres", "sqlite" or no value, not "${driver}".`)
  if (driver && !env.NUXT_DATABASE_URL)
    throw new Error('NUXT_DATABASE_DRIVER=postgres needs the address of the server in NUXT_DATABASE_URL.')
  if (env.NUXT_DATABASE_URL)
    return { driver: 'postgres', url: env.NUXT_DATABASE_URL }
  return { driver: 'pglite', dir: env.NUXT_PGLITE_DIR || '.data/pglite' }
}

/** The environment that names this database, for a process the caller starts. */
export function databaseEnv(config: DatabaseConfig): Record<string, string> {
  if (config.driver === 'sqlite')
    return { NUXT_DATABASE_DRIVER: 'sqlite', NUXT_DB_PATH: config.path }
  if (config.driver === 'pglite')
    return { NUXT_DATABASE_DRIVER: '', NUXT_DATABASE_URL: '', NUXT_PGLITE_DIR: config.dir }
  return { NUXT_DATABASE_DRIVER: '', NUXT_DATABASE_URL: config.url }
}

/** Where the database is, for a message: the URL without its password. */
export function describeDatabase(config: DatabaseConfig): string {
  if (config.driver === 'sqlite')
    return `SQLite ${config.path}`
  if (config.driver === 'pglite')
    return `PGlite ${config.dir}`
  // A malformed address can hold the password in its path, which PostgreSQL
  // names in its answer, and the error of `new URL` gives it whole.
  const url = URL.parse(config.url)
  const server = url?.host || url?.searchParams.get('host')
  if (!url || !server || url.pathname.includes('@'))
    throw new Error('NUXT_DATABASE_URL is not the address of a server.')
  return `PostgreSQL ${server}${url.pathname}`
}
