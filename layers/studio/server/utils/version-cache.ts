import { currentSpace } from './space'

/** What the server keeps in memory about published versions, by version id, which no two spaces share. */
export interface VersionCache<T> {
  get: (id: number) => T | undefined
  /** Keeps `value` for a version of `space`, by default the current one. */
  set: (id: number, value: T, space?: number) => void
  /** Keeps the versions `published` of the current space, and forgets its others. */
  keep: (published: ReadonlySet<number>) => void
}

export function createVersionCache<T>(): VersionCache<T> {
  const entries = new Map<number, { space: number, value: T }>()
  return {
    get: id => entries.get(id)?.value,
    set: (id, value, space = currentSpace()) => void entries.set(id, { space, value }),
    keep(published) {
      const current = currentSpace()
      for (const [id, { space }] of entries) {
        if (space === current && !published.has(id))
          entries.delete(id)
      }
    },
  }
}
