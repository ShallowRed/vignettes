/**
 * The address of a space: the rule of its name, which stands in the path of the
 * studio and in the host of the decks. The scripts run this module with Node, so
 * it names the modules it imports by relative path.
 */

/**
 * The names that no space takes: the first segment of each route and page and
 * of each file of `public/` that has the form of a name, which
 * `test/unit/origins.test.ts` checks, the hosts an instance may give to its
 * other services, the names that people would read as those of the operator,
 * and `default`, the name the migration gave to the first space.
 */
export const RESERVED_SPACE_NAMES: ReadonlySet<string> = new Set([
  'account',
  'admin',
  'api',
  'auth',
  'backgrounds',
  'collab',
  'confidentialite',
  'deck-pass',
  'edit',
  'editor-frame',
  'frozen',
  'images',
  'login',
  'media',
  'p',
  'pictograms',
  'projects',
  'recette',
  'slides',
  'spaces',
  'themes',
  'tokens',
  'trash',
  'unlock',
  'users',
  // Hosts of the instance.
  'app',
  'csplab',
  'docs',
  'errors',
  'mail',
  'staging',
  'stats',
  'www',
  // Hosts that mail programs, browsers and certificate authorities look for.
  'autoconfig',
  'autodiscover',
  'ftp',
  'imap',
  'mta-sts',
  'ns1',
  'ns2',
  'pop',
  'smtp',
  'webmail',
  'wpad',
  // The operator, for the person who reads the address.
  'abuse',
  'aide',
  'assistance',
  'billing',
  'compte',
  'connexion',
  'contact',
  'facturation',
  'help',
  'hostmaster',
  'legal',
  'mentions-legales',
  'noreply',
  'official',
  'officiel',
  'paiement',
  'payment',
  'postmaster',
  'privacy',
  'root',
  'securite',
  'security',
  'signin',
  'signup',
  'status',
  'support',
  'webmaster',
  'default',
])

/** The name of the product: a space that carries it would pass for one of the operator. */
const PRODUCT_NAME = 'vignettes'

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
  return hasSpaceNameForm(name) && !RESERVED_SPACE_NAMES.has(name) && !name.includes(PRODUCT_NAME)
}

/** The address of a page or a route of a space on the studio. */
export function spacePath(name: string, path: string): string {
  return `/${name}${path}`
}

/**
 * The space a path of the studio names in its first segment, and the path
 * inside it. A segment that a space can have as its name counts, whether a
 * space has it or not: the reserved names hold every other first segment.
 */
export function splitSpacePath(path: string): { space: string | null, path: string } {
  const name = /^\/([^/?#]*)/.exec(path)?.[1] ?? ''
  if (!isSpaceName(name))
    return { space: null, path }
  const rest = path.slice(name.length + 1)
  return { space: name, path: rest.startsWith('/') ? rest : `/${rest}` }
}

/** The origin that serves the decks of a space: a subdomain of the deck origin of the instance. */
export function deckOriginOf(name: string, decks: string): string {
  const { protocol, host } = new URL(decks)
  return `${protocol}//${name}.${host}`
}

/** The label a host adds before the host of the deck origin, the name of a space; null for any other host. */
export function spaceOfHost(host: string, decksHost: string): string | null {
  const label = host.endsWith(`.${decksHost}`) ? host.slice(0, -decksHost.length - 1) : ''
  return label && !label.includes('.') ? label : null
}

/** The addresses of the studio and of the decks of an instance. */
interface InstanceAddresses {
  studio?: string | null
  decks?: string | null
}

/**
 * The name no space takes on an instance whose studio is a subdomain of its
 * deck origin: the deck origin of that space would be the studio.
 */
export function studioLabel({ studio, decks }: InstanceAddresses): string | null {
  return studio && decks ? spaceOfHost(new URL(studio).host, new URL(decks).host) : null
}

/**
 * Why no space takes this name on the instance of these addresses:
 * `not-a-name` for a text that `isSpaceName` refuses, `studio` for the name
 * the studio has under the deck domain; null for a name a space can take.
 */
export function spaceNameRefusal(name: string, addresses: InstanceAddresses): 'not-a-name' | 'studio' | null {
  if (!isSpaceName(name))
    return 'not-a-name'
  return name === studioLabel(addresses) ? 'studio' : null
}
