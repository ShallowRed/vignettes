import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The migrations that need the one before them deployed alone first, by the
 * tag of their file, per adapter: a server that still runs the code before
 * that one must keep working on its schema, and a database that skips it
 * would lose that version to go back to.
 */
export const MIGRATION_STEPS: Record<'postgres' | 'sqlite', readonly string[]> = {
  postgres: ['0006_space_isolation'],
  sqlite: ['0024_space_isolation'],
}

/**
 * The tags of the migrations of `folder` that drizzle applies on a database
 * whose last migration was created at `lastAppliedAt`: those of a later date,
 * the rule of drizzle's migrators.
 */
export function pendingMigrations(folder: string, lastAppliedAt: number | undefined): string[] {
  const journal = JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf-8')) as { entries: { tag: string, when: number }[] }
  return journal.entries.filter(entry => lastAppliedAt === undefined || entry.when > lastAppliedAt).map(entry => entry.tag)
}

/**
 * Refuses to apply a migration of `steps` with the one before it, on a
 * database that has recorded a migration. A new database takes them all.
 */
export function refuseJoinedSteps(folder: string, lastAppliedAt: number | undefined, steps: readonly string[]): void {
  if (lastAppliedAt === undefined)
    return
  const pending = pendingMigrations(folder, lastAppliedAt)
  for (const step of steps) {
    const at = pending.indexOf(step)
    if (at > 0)
      throw new Error(`The migration ${step} needs ${pending[at - 1]} deployed alone first: start once on the version that precedes it, then on this one.`)
  }
}
