import type { AddressRead, CheckFinding, DeckCheck, LocalizedText, PlacedMediaReference } from '@vignettes/core/deck'
import { isRefusedEmbedUrl } from '@vignettes/core/deck'
import { deckStorybook, storybookRoot } from './story-url.ts'

/** The media scheme of a story of the deck's Storybook: `src="story:<id>"`. */
export const STORY_SCHEME = 'story'

/** Why the index of the Storybook was not read. */
type UncheckedReason = Extract<AddressRead, { state: 'failed' }>['reason'] | 'relative' | 'http' | 'no-entries'

/** Each reason, in each language. */
const UNCHECKED_REASONS: Readonly<Record<UncheckedReason, LocalizedText>> = {
  'relative': { fr: 'l\'adresse du Storybook n\'est pas une adresse complète en https:', en: 'the address of the Storybook is not a full https: address' },
  'http': { fr: 'le Storybook est servi en http: par un autre hôte que localhost et 127.0.0.1', en: 'the Storybook is served over http: by a host other than localhost and 127.0.0.1' },
  'network': { fr: 'le réseau n\'a pas répondu', en: 'the network did not answer' },
  'status': { fr: 'le serveur a répondu par une erreur ou une redirection', en: 'the server answered with an error or a redirection' },
  'not-json': { fr: 'la réponse n\'est pas du JSON', en: 'the answer is not JSON' },
  'too-large': { fr: 'la réponse dépasse 5 Mo', en: 'the answer is over 5 MB' },
  'refused': { fr: 'l\'adresse n\'est pas lue par la ligne de commande', en: 'the command line does not read this address' },
  'no-entries': { fr: 'l\'index n\'a pas de champ entries', en: 'the index has no entries field' },
}

/** The address of the index of the Storybook at `base`, when the command line reads it: `https:`, or `http:` to a host of `LOCAL_HTTP_HOSTS`. */
function indexAddress(base: string): string | { unread: 'relative' | 'http' } {
  const protocol = URL.parse(base)?.protocol
  if (protocol === 'http:' && isRefusedEmbedUrl(base))
    return { unread: 'http' }
  if (protocol !== 'https:' && protocol !== 'http:')
    return { unread: 'relative' }
  return `${storybookRoot(base)}/index.json`
}

function finding(reference: PlacedMediaReference, code: string, message: LocalizedText): CheckFinding {
  return { code, message, line: reference.line, column: reference.column, length: reference.length }
}

function unchecked(reference: PlacedMediaReference, reason: UncheckedReason): CheckFinding {
  const why = UNCHECKED_REASONS[reason]
  return finding(reference, 'story-unchecked', {
    fr: `Stories non vérifiées : ${why.fr}.`,
    en: `Stories not checked: ${why.en}.`,
  })
}

/** Whether `id` names a story of the `entries` of an index, as an own key. */
function isStory(entries: object, id: string): boolean {
  if (!Object.hasOwn(entries, id))
    return false
  const entry: unknown = (entries as Record<string, unknown>)[id]
  return typeof entry === 'object' && entry !== null && (entry as { type?: unknown }).type === 'story'
}

/**
 * The check of the stories a deck cites: it reads the `index.json` of the
 * deck's Storybook and finds each id absent from its `entries` or that names
 * a documentation page. A deck without a `storybook` key, and an index the
 * command line could not read, give one problem, on the first story.
 */
export const STORY_CHECK: DeckCheck = {
  scheme: STORY_SCHEME,
  codes: { 'story-unknown': 'warning', 'story-storybook-missing': 'warning', 'story-unchecked': 'info' },
  addresses: (_, meta) => {
    const base = deckStorybook(meta)
    const address = base && indexAddress(base)
    return typeof address === 'string' ? [address] : []
  },
  problems: (references, reads, meta) => {
    const [first] = references
    const base = deckStorybook(meta)
    if (!first)
      return []
    if (!base) {
      return [finding(first, 'story-storybook-missing', {
        fr: 'La présentation cite une story sans clé storybook dans son en-tête : la diapositive n\'affiche pas la story.',
        en: 'The deck cites a story without a storybook key in its header: the slide does not show the story.',
      })]
    }
    const address = indexAddress(base)
    if (typeof address !== 'string')
      return [unchecked(first, address.unread)]
    const read: AddressRead = reads.get(address) ?? { state: 'failed', reason: 'refused' }
    if (read.state === 'failed')
      return [unchecked(first, read.reason)]
    const entries = typeof read.body === 'object' && read.body !== null ? (read.body as { entries?: unknown }).entries : undefined
    if (typeof entries !== 'object' || entries === null)
      return [unchecked(first, 'no-entries')]
    return references.filter(reference => !isStory(entries, reference.id)).map(reference => finding(reference, 'story-unknown', {
      fr: `La story « ${reference.id} » est absente de l'index du Storybook ${base}.`,
      en: `The story “${reference.id}” is not in the index of the Storybook ${base}.`,
    }))
  },
}
