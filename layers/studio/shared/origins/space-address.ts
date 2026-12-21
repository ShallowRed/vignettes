/**
 * The address of a space: the rule of its name, which stands in the path of the
 * studio and in the host of the decks. The scripts run this module with Node, so
 * it names the modules it imports by relative path.
 */

/**
 * The names that no space takes: the first segment of each route and page and
 * of each file of `public/` that has the form of a name, which
 * `test/unit/origins.test.ts` checks, the hosts an instance may give to its
 * other services, and `default`, the name the migration gave to the first
 * space.
 */
export const RESERVED_SPACE_NAMES: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'auth',
  'backgrounds',
  'collab',
  'confidentialite',
  'deck-pass',
  'edit',
  'frozen',
  'images',
  'login',
  'media',
  'p',
  'pictograms',
  'projects',
  'recette',
  'slides',
  'themes',
  'tokens',
  'trash',
  'unlock',
  'users',
  // Hosts of the instance.
  'app',
  'errors',
  'mail',
  'staging',
  'stats',
  'www',
  'default',
])

/**
 * A DNS label in lower case. A label with two hyphens in third and fourth
 * position is left out: RFC 5891 keeps it for the encoded names, `xn--…`.
 */
const SPACE_NAME = /^(?!..--)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** Whether a text has the form of the name of a space, reserved or not. */
export function hasSpaceNameForm(name: string): boolean {
  return SPACE_NAME.test(name)
}

/** Whether a space may take this name. */
export function isSpaceName(name: string): boolean {
  return hasSpaceNameForm(name) && !RESERVED_SPACE_NAMES.has(name)
}
