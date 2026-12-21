import type { SpaceStore } from '../ports.ts'
import type { SqliteDb } from './index.ts'
import { asc } from 'drizzle-orm'
import { spaces } from './schema.ts'

/** SQLite adapter for the spaces of the instance. */
export function createSpaceStore(db: SqliteDb): SpaceStore {
  return {
    async list() {
      return db.select({ id: spaces.id, slug: spaces.slug, name: spaces.name }).from(spaces).orderBy(asc(spaces.id)).all()
    },
  }
}
