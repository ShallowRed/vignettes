import type { DeckDirectoryEntry } from '@vignettes/core/deck'
import type { LifecycleRefusal } from '@vignettes/core/lifecycle-refusals'
import type { Lifecycle } from '../access/status'

/**
 * The rules of the freeze and the unfreeze of a deck: each function answers a
 * code of `LIFECYCLE_REFUSALS`, or null when the change may happen.
 */

type NameTaken = Extract<LifecycleRefusal, 'name-taken'>

/** What the freeze reads of a bundle, `readBundleState` of `server/utils/frozen-bundle.ts`. */
export interface BundleState {
  /** Whether the page of the deck, `slides/<slug>--standalone/index.html`, exists. */
  page: boolean
  /** `source/<slug>.md`, the text the bundle was built from. */
  source: string | null
  /** The address of the loaded files in the static bucket, from the publication mark. */
  base: string | null
}

/** A deck of the alias directory, trashed or not: the names `/p/` and `/frozen/` resolve to it. */
export type DirectoryEntryNames = Pick<DeckDirectoryEntry, 'slug' | 'alias' | 'frozenBundle'>

/** The deck the freeze changes. */
export interface LifecycleDeck {
  slug: string
  alias?: string
  lifecycle: Lifecycle
  /** The text of the published version; null when the deck has none. */
  publishedText: string | null
}

/**
 * `name-taken` when another deck of the directory answers to `name`, by its
 * bundle (`frozenBundle ?? slug`), its slug or its alias: `/frozen/<name>/`
 * would then serve the files of one deck behind the access of another.
 */
export function bundleNameClash(entries: readonly DirectoryEntryNames[], slug: string, name: string): NameTaken | null {
  const taken = entries.some(entry => entry.slug !== slug
    && [entry.frozenBundle ?? entry.slug, entry.slug, entry.alias].includes(name))
  return taken ? 'name-taken' : null
}

/**
 * `name-taken` when `alias`, given to the deck `slug`, is the slug of another
 * deck (`slugs`, trashed decks included) or a name another deck of the
 * directory answers to: `/slides/<alias>` would lead to one of two decks.
 */
export function aliasClash(entries: readonly DirectoryEntryNames[], slugs: ReadonlySet<string>, slug: string, alias: string): NameTaken | null {
  return alias !== slug && slugs.has(alias) ? 'name-taken' : bundleNameClash(entries, slug, alias)
}

/** `name-taken` when the slug of a deck being created is the alias of another deck: `/slides/<slug>` leads to that deck. */
export function slugClash(entries: readonly DirectoryEntryNames[], slug: string): NameTaken | null {
  return entries.some(entry => entry.slug !== slug && entry.alias === slug) ? 'name-taken' : null
}

/**
 * Whether `deck` may become `target` on the bundle `bundle`: the deck has an
 * alias, the page of the bundle exists, the bundle is published when the
 * instance has a static bucket, its text is the published version, and no
 * other deck of `taken` answers to its name.
 */
export function freezeRefusal(
  deck: LifecycleDeck,
  target: Exclude<Lifecycle, 'live'>,
  bundle: BundleState & { name: string },
  taken: readonly DirectoryEntryNames[],
  hasStaticBucket: boolean,
): Exclude<LifecycleRefusal, 'not-frozen' | 'changed' | 'frozen'> | null {
  if (deck.lifecycle === target)
    return 'already'
  if (!deck.alias)
    return 'no-alias'
  if (!bundle.page)
    return 'no-bundle'
  if (hasStaticBucket && !bundle.base)
    return 'unpublished'
  if (deck.publishedText === null || bundle.source !== deck.publishedText)
    return 'stale'
  return bundleNameClash(taken, deck.slug, bundle.name)
}

export function unfreezeRefusal(deck: Pick<LifecycleDeck, 'lifecycle'>): Extract<LifecycleRefusal, 'not-frozen'> | null {
  return deck.lifecycle === 'live' ? 'not-frozen' : null
}
