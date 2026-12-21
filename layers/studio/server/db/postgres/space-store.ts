import type { SpaceStore } from '../ports.ts'
import type { PostgresDb } from './index.ts'
import { asc } from 'drizzle-orm'
import { spaces } from './schema.ts'

/** PostgreSQL adapter for the spaces of the instance. */
export function createSpaceStore(db: PostgresDb): SpaceStore {
  return {
    list: () => db.select({ id: spaces.id, slug: spaces.slug, name: spaces.name }).from(spaces).orderBy(asc(spaces.id)),
  }
}
