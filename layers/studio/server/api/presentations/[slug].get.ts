import type { DeckDraftSource } from '#shared/presentations'
import { servedAccess } from '#shared/access'
import { resolveDeckStatus, splitFrontmatter } from '@vignettes/core/deck'
import { servedText } from '../../reading/served-text'
import { assertCanReadDraft, gateDeckAccess, gateOptionsOf, isFreezeRead } from '../../utils/access'
import { currentDraftText, useDraftStore } from '../../utils/collab'
import { serverConfig } from '../../utils/config'
import { useDbContent, useDeckMeta } from '../../utils/sources'
import { currentSpace, spacePublishes } from '../../utils/space'

/**
 * Serve a deck by slug from its published database version. For managed decks the
 * database row is the status/access truth (admin edits win over the served
 * frontmatter).
 *
 * `?draft` (editors only) loads the working draft instead, with the published
 * text alongside so the editor can tell which changes the visitors do not see yet.
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug) {
    throw createError({ statusCode: 400, statusMessage: 'Slug parameter is required' })
  }

  if ('draft' in getQuery(event)) {
    await assertCanReadDraft(event, slug)
    const store = useDbContent()
    // The text of the open room, keystrokes not yet stored included, as `markdown?draft` reads it.
    const draft = await currentDraftText(slug)
    const published = await store.source.load(slug)
    const content = draft ?? published?.raw
    if (!content) {
      throw createError({ statusCode: 404, statusMessage: 'Not found' })
    }
    const meta = await useDeckMeta().get(slug)
    return {
      content,
      space: currentSpace(),
      status: meta?.managed ? meta.status : servedAccess({ status: resolveDeckStatus(content) }, await spacePublishes()).status,
      title: meta?.managed ? meta.title : (splitFrontmatter(content).data.title as string | undefined),
      from: draft ? 'draft' as const : 'published' as const,
      writable: useDraftStore().isWritable(),
      // Echoed back by a solo save so a concurrent draft is detected, not clobbered.
      stamp: await useDraftStore().stamp(slug),
      publishedRaw: published?.raw ?? null,
      publishedAt: (await store.publishedAt(slug))?.getTime() ?? null,
      publishedVersion: await store.publishedVersion(slug),
    } satisfies DeckDraftSource
  }

  const published = await useDbContent().source.load(slug)
  if (!published) {
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  }

  const stub = published.raw
  const gate = await gateOptionsOf(slug)
  if (!gate)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const bundle = serverConfig().bundle
  // /frozen/** gates the bundle on its deck when it serves it.
  if (!isFreezeRead(import.meta.prerender, bundle, slug))
    await gateDeckAccess(event, gate)

  // A frozen bundle carries its own Storybook copy: point the deck's embeds at it.
  const content = servedText(stub, bundle.enabled && bundle.storybookUrl ? { storybook: bundle.storybookUrl } : undefined)
  return { content, status: gate.status, writable: useDraftStore().isWritable() }
})
