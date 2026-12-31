import { authorOf } from '#shared/presentations'
import { DeckWriteError, prepareDeckWrite } from '@vignettes/core/deck'
import { isDigest, textDigest } from '@vignettes/core/digest'
import { assertCanEditDeck, assertDeckExists } from '../../utils/access'
import { currentDraftText, hasRoom, recordDraftSnapshot, useDraftStore, writeDraftText } from '../../utils/collab'
import { useDbContent } from '../../utils/sources'
import { countText } from '../../utils/text-volume'

/**
 * PUT /api/presentations/:slug, body `{ raw, stamp?, publishedVersion?,
 * draftDigest? }`: save the draft of a deck. Refused while a real-time session
 * is open.
 *
 * `stamp` is that of the draft the save loaded, null without one, and
 * `publishedVersion` then names the version it loaded. `draftDigest` also
 * catches a write within the same second. Without `stamp` and `draftDigest`,
 * the save overwrites the draft.
 *
 * @throws {409} `data.conflict`: the draft is another one than the save loaded
 * @throws {429} `text-volume`: the account wrote too much text in a few minutes
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug) {
    throw createError({ statusCode: 400, statusMessage: 'Missing slug' })
  }

  const editor = await assertCanEditDeck(event, slug, { contentToken: true })
  await assertDeckExists(slug)

  const drafts = useDraftStore()
  if (!drafts.isWritable()) {
    throw createError({ statusCode: 503, statusMessage: 'Draft storage is unavailable on this deployment' })
  }

  if (hasRoom(slug)) {
    throw createError({ statusCode: 409, statusMessage: 'A collab session is open for this deck; edits flow through it' })
  }

  const body = await readBody(event)
  const raw = body?.raw

  if (typeof raw !== 'string') {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { raw: string }' })
  }

  const loadedDigest = body.draftDigest
  if (loadedDigest !== undefined && loadedDigest !== null && !isDigest(loadedDigest)) {
    throw createError({ statusCode: 400, statusMessage: 'draftDigest must be null or the SHA-256 of the draft, in lowercase hexadecimal' })
  }

  // `stamp` is what the client loaded (null = no draft then). Undefined means a
  // client that does not participate in the check (kept working).
  const base = body?.stamp
  if (base !== undefined) {
    const current = await drafts.stamp(slug)
    if (current !== (base ?? null) && !await holdsPublishedText(slug, base, body?.publishedVersion)) {
      throw createError({
        statusCode: 409,
        statusMessage: 'This draft was saved by someone else since you opened it',
        data: { conflict: true, stamp: current },
      })
    }
  }

  if (loadedDigest !== undefined) {
    const stored = await currentDraftText(slug)
    const storedDigest = stored === null ? null : await textDigest(stored)
    if (storedDigest !== loadedDigest && !(loadedDigest === null && await holdsPublishedText(slug, null, body.publishedVersion))) {
      throw createError({
        statusCode: 409,
        statusMessage: 'This draft was saved by someone else since you opened it',
        data: { conflict: true },
      })
    }
  }

  try {
    const prepared = prepareDeckWrite({ slug, raw })
    countText(editor, prepared.raw)
    await writeDraftText(prepared.slug, prepared.raw, authorOf(editor))
    // An explicit save is a moment worth keeping.
    await recordDraftSnapshot(prepared.slug, prepared.raw, { by: authorOf(editor), force: true })
    return {
      ok: true,
      key: `draft:${prepared.slug}`,
      bytes: new TextEncoder().encode(prepared.raw).length,
      stamp: await drafts.stamp(prepared.slug),
      ...(loadedDigest === undefined ? {} : { draftDigest: loadedDigest as string | null }),
    }
  }
  catch (error) {
    if (error instanceof DeckWriteError)
      throw createError({ statusCode: 400, statusMessage: error.message })
    throw error
  }
})

/**
 * A save that loaded no draft meets the draft an editor stored by opening the
 * deck: it passes while that draft is the published text and the version it
 * loaded is still the one served.
 */
async function holdsPublishedText(slug: string, base: unknown, loadedVersion: unknown): Promise<boolean> {
  if (base !== null || typeof loadedVersion !== 'number')
    return false
  const content = useDbContent()
  if (await content.publishedVersion(slug) !== loadedVersion)
    return false
  const published = await content.source.load(slug)
  return published !== null && await currentDraftText(slug) === published.raw
}
