import { DeckSlugSchema } from '#shared/presentations'
import { DECK_LIMIT_REFUSAL } from '@vignettes/core/deck'
import { z } from 'zod'
import { PublishedVersionChangedError } from '../../db/ports'
import { assertContentScript } from '../../utils/access'
import { actorLabel } from '../../utils/actor'
import { announcePublication, followPublication } from '../../utils/collab'
import { pushStubs } from '../../utils/content-push'
import { checkForPublication } from '../../utils/deck-reading'
import { PublicationRefusedError } from '../../utils/publication'
import { READING_LIMITS } from '../../utils/reading-queue'
import { useContentArchive, useProjectStore } from '../../utils/sources'
import { spacePublishes } from '../../utils/space'

const BodySchema = z.object({
  stubs: z.array(z.object({
    slug: DeckSlugSchema,
    raw: z.string().min(1),
    registry: z.object({ alias: DeckSlugSchema }).nullable(),
  })).min(1),
  apply: z.boolean(),
  folder: z.string().min(1).optional(),
})

/**
 * POST /api/content/push, for `content:push`: publish stubs of the content
 * directory, or plan it without `apply`. A refusal writes none of the decks.
 *
 * A created deck takes its access from its frontmatter, and its folder from
 * `folder`. A known deck keeps both, and a `folder` that differs from its own is
 * refused. A `registry` entry writes the alias alone. In a space that does not
 * publish, each deck written turns private and loses its password, and
 * `keptPrivate` says that its text asked for another status.
 *
 * The answer gives the `action` of each deck: a frozen or archived deck is left
 * with `frozen`, and a trashed one with `trashed`. For a republished deck,
 * `draft` says what became of its draft: `updated`, `kept` when it holds
 * unpublished changes, `none` without a draft, or `failed`.
 *
 * @throws {400} the body is invalid, or the folder does not exist
 * @throws {400} `data.problems`: a deck holds an error of `checkDeck` or is too heavy to read; each problem names its deck
 * @throws {400} `deck-limit`: the push would take the space past its limit of decks
 * @throws {409} `name-taken`: an alias or a created slug belongs to another deck
 * @throws {409} `data.conflict`: a published version changed while the server read the decks
 * @throws {429} the account already has two decks read, or used up its time of slow readings
 * @throws {503} the server did not read every deck in time; `Retry-After` gives the delay
 */
export default defineEventHandler(async (event) => {
  const actor = await assertContentScript(event)
  const parsed = BodySchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: `Invalid push: ${parsed.error.issues.map(i => i.path.join('.') || i.message).join(', ')}` })
  const { stubs, apply, folder } = parsed.data
  if (folder && !await useProjectStore().isLive(folder))
    throw createError({ statusCode: 400, statusMessage: `No folder "${folder}"` })
  try {
    // Every deck is read in the time of this one request.
    const end = Date.now() + READING_LIMITS.requestMs
    const keepers: (() => void)[] = []
    const { results, republished } = await pushStubs(useContentArchive(), stubs, {
      apply,
      folder,
      publishes: await spacePublishes(),
      check: async (raw) => {
        const { problems, published } = await checkForPublication(event, raw, actor, Math.max(0, end - Date.now()))
        keepers.push(published)
        return problems
      },
    })
    if (apply)
      keepers.forEach(keep => keep())
    const written = results.filter(r => r.action === 'create' || r.action === 'republish')
    if (apply && written.length)
      console.info(`[content] ${actorLabel(actor)} pushed ${written.map(r => `${r.slug} (${r.action})`).join(', ')}`)
    // The versions are written: a failed follow names its deck and the others go on.
    for (const { slug, previous, raw } of republished) {
      const result = results.find(r => r.slug === slug)!
      result.draft = await followPublication(slug, previous, raw, { apply }).catch((error: Error) => {
        console.warn(`[content] the draft of "${slug}" did not follow the pushed version: ${error.message}`)
        return 'failed' as const
      })
      if (apply)
        announcePublication(slug)
    }
    return results
  }
  catch (error) {
    if (error instanceof PublicationRefusedError)
      throw createError({ statusCode: 400, statusMessage: error.message, data: { problems: error.problems } })
    if (error instanceof PublishedVersionChangedError)
      throw createError({ statusCode: 409, statusMessage: `${error.message}: push again`, data: { conflict: true } })
    const { statusCode } = error as { statusCode?: number }
    if (statusCode === 503)
      throw createError({ statusCode: 503, statusMessage: stubs.length > 1 ? 'The server did not read every deck in time: send them in several pushes' : 'The server has other decks to read first: push again in a moment' })
    // A refusal of `LIFECYCLE_REFUSALS` keeps its 409 and its `data.reason`, as the limit of the space keeps its own.
    if (statusCode === 409 || statusCode === 429 || (error as { data?: { reason?: string } }).data?.reason === DECK_LIMIT_REFUSAL)
      throw error
    throw createError({ statusCode: 400, statusMessage: (error as Error).message })
  }
})
