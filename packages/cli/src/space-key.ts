import { FIRST_SPACE } from '@vignettes/core/deck'

/**
 * The key of a space in `state.json` and in `folders.json`: the origin of the
 * instance for its first space, which keeps the records of an instance without
 * space addresses, and the id of the space after it for another one, since a
 * space may change its name.
 */
export function spaceKey(origin: string, id: number = FIRST_SPACE): string {
  return id === FIRST_SPACE ? origin : `${origin}#${id}`
}

/** The instance and the id of the space of a key of `spaceKey`. */
export function readSpaceKey(key: string): { instance: string, id: number } {
  const [instance = key, id] = key.split('#')
  return { instance, id: id === undefined ? FIRST_SPACE : Number(id) }
}
