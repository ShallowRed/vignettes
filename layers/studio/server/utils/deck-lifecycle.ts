import type { Lifecycle } from '#shared/access'
import type { DirectoryEntryNames, FreezeRequest } from '#shared/presentations'
import type { LifecycleRefusal } from '@vignettes/core/lifecycle-refusals'
import type { H3Event } from 'h3'
import type { DeckMetaRecord } from '../db/ports'
import type { Actor } from './actor'
import { freezeRefusal, slugClash, unfreezeRefusal } from '#shared/presentations'
import { FIRST_SPACE } from '#shared/spaces'
import { staticBase } from '#shared/storage/static-s3'
import { isDeckSlug } from '@vignettes/core/deck'
import { actorLabel } from './actor'
import { readBundleState } from './frozen-bundle'
import { securityLog } from './security-log'
import { deckDirectory, useDbContent, useDeckMeta, useVersionHistory } from './sources'
import { currentSpace } from './space'

/**
 * The freeze and the unfreeze of a deck, the one module that writes the
 * `lifecycle` and the `frozenBundle` of an existing deck for a request. A
 * freeze serves the deck from a bundle already published, built from its
 * published version; an unfreeze makes it editable again and keeps its bundle
 * for the next freeze. It also checks the names a deck takes in the alias
 * directory.
 */

/** What both routes answer. */
export interface LifecycleChange {
  slug: string
  lifecycle: Lifecycle
  frozenBundle: string | null
}

async function untrashedDeck(slug: string): Promise<DeckMetaRecord> {
  const deck = await useDeckMeta().get(slug)
  if (!deck)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return deck
}

/** The decks of the alias directory other than `slug`, the trashed ones included: a restore brings one back unchecked. */
export async function otherDirectoryNames(slug: string): Promise<DirectoryEntryNames[]> {
  const [listed, trashed] = await Promise.all([deckDirectory.list(), useDeckMeta().listTrashed()])
  return [...listed, ...trashed.flatMap(deck => deck.alias ? [{ slug: deck.slug, alias: deck.alias, frozenBundle: deck.frozenBundle }] : [])]
    .filter(entry => entry.slug !== slug)
}

/** Refuses a new slug that a deck holds, in the trash included, or that another deck answers to: `/slides/<alias>` leads to the deck of that alias. */
export async function assertFreeSlug(slug: string): Promise<void> {
  if (await useDeckMeta().existsIncludingTrashed(slug))
    throw createError({ statusCode: 409, statusMessage: `A deck "${slug}" already exists (it may be in the trash)` })
  if (slugClash(await otherDirectoryNames(slug), slug))
    throw lifecycleConflict('name-taken', slug)
}

const REFUSAL_MESSAGES: Record<LifecycleRefusal, string> = {
  'no-alias': 'The deck has no alias to serve its bundle under',
  'no-bundle': 'No bundle holds the page of this deck',
  'unpublished': 'The bundle is not published in the static bucket',
  'stale': 'The bundle was built from another text than the published version',
  'name-taken': 'Another deck answers to this name, by its slug, its alias or its bundle',
  'already': 'The deck is already in this state',
  'not-frozen': 'The deck is not frozen',
  'changed': 'The deck changed while it was being frozen or unfrozen',
  'frozen': 'The deck is frozen',
}

/** The 409 of a refusal, its code in `data.reason`; `subject` names the deck in a batch. */
export function lifecycleConflict(reason: LifecycleRefusal, subject?: string): Error {
  const message = REFUSAL_MESSAGES[reason]
  return createError({ statusCode: 409, statusMessage: subject ? `${subject}: ${message}` : message, data: { reason } })
}

/**
 * Freezes a deck of the first space. The bundles of the bucket are named
 * without their space, so a deck of another space could take the bundle of a
 * deck it may not read: `routes/frozen` serves none there either. The 409 has no
 * code of `LIFECYCLE_REFUSALS`.
 */
export async function freezeDeck(event: H3Event, actor: Actor, slug: string, request: FreezeRequest): Promise<LifecycleChange> {
  if (currentSpace() !== FIRST_SPACE)
    throw createError({ statusCode: 409, statusMessage: 'A deck is frozen in the first space of the instance alone' })
  const deck = await untrashedDeck(slug)
  const target = request.archive ? 'archived' : 'frozen'
  const version = await useDbContent().publishedVersion(slug)
  const publishedText = version === null ? null : (await useVersionHistory().load(slug, version))?.raw ?? null

  // Without a name in the request, the first name whose bundle holds the page of the deck.
  const names = request.bundle ? [request.bundle] : [...new Set([deck.frozenBundle, deck.alias, slug])].filter((name): name is string => !!name && isDeckSlug(name))
  let bundle = { name: names[0]!, ...await readBundleState(names[0]!, slug) }
  for (const name of names.slice(1)) {
    if (bundle.page)
      break
    bundle = { name, ...await readBundleState(name, slug) }
  }

  const hasStaticBucket = staticBase(useRuntimeConfig(event).app.cdnURL) !== undefined
  const refusal = freezeRefusal({ ...deck, publishedText }, target, bundle, await otherDirectoryNames(slug), hasStaticBucket)
  if (refusal)
    throw lifecycleConflict(refusal)
  if (!await useDeckMeta().setLifecycle(slug, { lifecycle: target, frozenBundle: bundle.name }, { lifecycle: deck.lifecycle, publishedVersion: version! }))
    throw lifecycleConflict('changed')

  securityLog(event, 'deck-lifecycle-change', { deck: slug, from: deck.lifecycle, to: target, bundle: bundle.name }, actorLabel(actor))
  return { slug, lifecycle: target, frozenBundle: bundle.name }
}

export async function unfreezeDeck(event: H3Event, actor: Actor, slug: string): Promise<LifecycleChange> {
  const deck = await untrashedDeck(slug)
  const refusal = unfreezeRefusal(deck)
  if (refusal)
    throw lifecycleConflict(refusal)
  if (!await useDeckMeta().setLifecycle(slug, { lifecycle: 'live' }, { lifecycle: deck.lifecycle }))
    throw lifecycleConflict('changed')

  securityLog(event, 'deck-lifecycle-change', { deck: slug, from: deck.lifecycle, to: 'live', bundle: deck.frozenBundle ?? null }, actorLabel(actor))
  return { slug, lifecycle: 'live', frozenBundle: deck.frozenBundle ?? null }
}
