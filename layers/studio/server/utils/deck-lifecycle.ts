import type { Lifecycle } from '#shared/access'
import type { DirectoryNames, FreezeRequest } from '#shared/presentations'
import type { LifecycleRefusal } from '@vignettes/core/lifecycle-refusals'
import type { H3Event } from 'h3'
import type { DeckMetaRecord } from '../db/ports'
import type { Actor } from './actor'
import { freezeRefusal, unfreezeRefusal } from '#shared/presentations'
import { staticBase } from '#shared/storage/static-s3'
import { isDeckSlug } from '@vignettes/core/deck'
import { actorLabel } from './actor'
import { readBundleState } from './frozen-bundle'
import { securityLog } from './security-log'
import { deckDirectory, useDbContent, useDeckMeta, useVersionHistory } from './sources'

/**
 * The freeze and the unfreeze of a deck, which write its `lifecycle` and its
 * `frozenBundle` after their checks. A freeze serves the deck from a
 * bundle already published, built from its published version; an unfreeze makes
 * it editable again and keeps its bundle for the next freeze.
 */

/** What both routes answer. */
export interface LifecycleChange {
  slug: string
  lifecycle: Lifecycle
  frozenBundle: string | null
}

function refuse(reason: LifecycleRefusal, statusMessage: string): Error {
  return createError({ statusCode: 409, statusMessage, data: { reason } })
}

async function untrashedDeck(slug: string): Promise<DeckMetaRecord> {
  const deck = await useDeckMeta().get(slug)
  if (!deck)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return deck
}

/** The decks of the alias directory other than `slug`, the trashed ones included: a restore brings one back unchecked. */
async function otherDirectoryNames(slug: string): Promise<DirectoryNames[]> {
  const [listed, trashed] = await Promise.all([deckDirectory.list(), useDeckMeta().listTrashed()])
  return [...listed, ...trashed.flatMap(deck => deck.alias ? [{ slug: deck.slug, alias: deck.alias, frozenBundle: deck.frozenBundle }] : [])]
    .filter(entry => entry.slug !== slug)
}

const REFUSAL_MESSAGES: Record<LifecycleRefusal, string> = {
  'no-alias': 'The deck has no alias to serve its bundle under',
  'no-bundle': 'No bundle holds the page of this deck',
  'unpublished': 'The bundle is not published in the static bucket',
  'stale': 'The bundle was built from another text than the published version',
  'name-taken': 'Another deck answers to the name of this bundle',
  'already': 'The deck is already in this state',
  'not-frozen': 'The deck is not frozen',
  'changed': 'The deck changed while it was being frozen or unfrozen',
  'frozen': 'The deck is frozen',
}

export async function freezeDeck(event: H3Event, actor: Actor, slug: string, request: FreezeRequest): Promise<LifecycleChange> {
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
    throw refuse(refusal, REFUSAL_MESSAGES[refusal])
  if (!await useDeckMeta().setLifecycle(slug, { lifecycle: target, frozenBundle: bundle.name }, { lifecycle: deck.lifecycle, publishedVersion: version! }))
    throw refuse('changed', REFUSAL_MESSAGES.changed)

  securityLog(event, 'deck-lifecycle-change', { deck: slug, from: deck.lifecycle, to: target, bundle: bundle.name }, actorLabel(actor))
  return { slug, lifecycle: target, frozenBundle: bundle.name }
}

export async function unfreezeDeck(event: H3Event, actor: Actor, slug: string): Promise<LifecycleChange> {
  const deck = await untrashedDeck(slug)
  const refusal = unfreezeRefusal(deck)
  if (refusal)
    throw refuse(refusal, REFUSAL_MESSAGES[refusal])
  if (!await useDeckMeta().setLifecycle(slug, { lifecycle: 'live' }, { lifecycle: deck.lifecycle }))
    throw refuse('changed', REFUSAL_MESSAGES.changed)

  securityLog(event, 'deck-lifecycle-change', { deck: slug, from: deck.lifecycle, to: 'live', bundle: deck.frozenBundle ?? null }, actorLabel(actor))
  return { slug, lifecycle: 'live', frozenBundle: deck.frozenBundle ?? null }
}
