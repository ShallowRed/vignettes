import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildStandalone } from '../../layers/studio/build/standalone.ts'

/**
 * The scripts that the operator runs on a deployed server, whose image holds the
 * built server alone (docs/operations.md, "Run a command on a server").
 */
export const COMMANDS = [
  'account-remove',
  'account-suspension',
  'space-create',
  'space-export',
  'space-limits',
  'space-owner',
  'space-publishes',
  'space-rename',
  'space-report',
  'space-suspension',
]

/** Builds `COMMANDS` into `<serverDir>/commands/`. */
export async function buildCommands(serverDir: string): Promise<void> {
  const entry = Object.fromEntries(COMMANDS.map(name => [name, fileURLToPath(new URL(`../${name}.ts`, import.meta.url))]))
  await buildStandalone(entry, join(serverDir, 'commands'), {
    // Nitro copies the first two beside the server, with their binary files; `pg` runs without the third.
    external: [/^better-sqlite3$/, /^@electric-sql\/pglite/, /^pg-native$/],
  })
}
