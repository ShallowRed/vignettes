import { isPrivileged } from '#shared/access'
import { keptPrivate } from '#shared/presentations'
import { DeckWriteError } from '@vignettes/core/deck'
import { isDigest, textDigest } from '@vignettes/core/digest'
import { PublishedVersionChangedError } from '../../../db/ports'
import { assertCanEditDeck } from '../../../utils/access'
import { forgetActor } from '../../../utils/actor'
import { announcePublication, currentDraftText } from '../../../utils/collab'
import { assertPublishable } from '../../../utils/publication'
import { useDbContent } from '../../../utils/sources'
import { spacePublishes } from '../../../utils/space'

function publishedConflict() {
  return createError({
    statusCode: 409,
    statusMessage: 'The published version differs from the one this publication was asked over',
    data: { conflict: true },
  })
}

/**
 * Publish a deck: derive the markdown from its draft and persist it as a new
 * immutable version (the explicit act separating "saved" from "visible").
 * POST /api/presentations/:slug/publish   body: { digest?, expectedPublished? }
 *
 * A client that knows the text it asks to publish sends its `digest`
 * (`textDigest`): the publication is refused (409, `data.conflict`) when the
 * draft, the live room included, holds another text, and the answer repeats the
 * digest it compared. A client that read the published version sends its
 * digest as `expectedPublished`, or null when there was none: the publication is
 * refused (409, `data.conflict`) when the published version is another one, and
 * the answer repeats the value it compared. A draft that holds an error of
 * `checkDeck`, or that the server cannot read, is refused (400, `data.problems`).
 * That reading takes a while: a version published meanwhile is refused too
 * (409, `data.conflict`), whatever the client sent. The answer carries
 * `keptPrivate` when the text asks for a status that the space does not allow.
 *
 * @throws {400} the slug is missing, or the body is invalid
 * @throws {400} `data.problems`: the draft holds an error of `checkDeck`, or is too heavy to read
 * @throws {404} the deck has no draft
 * @throws {409} `data.conflict`: the draft or the published version is another one than the client read
 * @throws {429} the account already has two decks read, or used up its time of slow readings
 * @throws {503} the server did not read the draft in time; `Retry-After` gives the delay
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')
  if (!slug) {
    throw createError({ statusCode: 400, statusMessage: 'Missing slug' })
  }

  const asker = await assertCanEditDeck(event, slug, { contentToken: true })

  const body = await readBody(event)
  const digest = body?.digest
  if (digest !== undefined && !isDigest(digest)) {
    throw createError({ statusCode: 400, statusMessage: 'digest must be the SHA-256 of the text, in lowercase hexadecimal' })
  }
  const expectedPublished: string | null | undefined = body?.expectedPublished
  if (expectedPublished !== undefined && expectedPublished !== null && !isDigest(expectedPublished)) {
    throw createError({ statusCode: 400, statusMessage: 'expectedPublished must be null or the SHA-256 of the published text, in lowercase hexadecimal' })
  }

  const draft = await currentDraftText(slug)

  if (!draft) {
    throw createError({ statusCode: 404, statusMessage: 'No draft to publish' })
  }

  // The version written is `draft`, the text whose digest was compared: a
  // keystroke that reaches the room meanwhile stays in the draft, and the next
  // publication carries it.
  if (digest !== undefined && await textDigest(draft) !== digest) {
    throw createError({
      statusCode: 409,
      statusMessage: 'The draft differs from the text this publication was asked for',
      data: { conflict: true },
    })
  }

  // The version this publication replaces: the save checks it in its
  // transaction, so a publication that lands meanwhile answers 409.
  const expectedPublishedVersion = await useDbContent().publishedVersion(slug)
  if (expectedPublished !== undefined) {
    const current = (await useDbContent().source.load(slug))?.raw
    if ((current === undefined ? null : await textDigest(current)) !== expectedPublished) {
      throw publishedConflict()
    }
  }

  // A text that holds an error stays a draft (docs/decisions/0020).
  const published = await assertPublishable(event, draft, asker)
  // The role, the right to edit, the freeze and the trash may have changed during the reading.
  forgetActor(event)
  const editor = await assertCanEditDeck(event, slug, { contentToken: true })

  try {
    // An account without a global role sets no access axis from the text it publishes.
    const result = await useDbContent().writer.save({ slug, raw: draft, actor: editor.login ?? 'unknown', accessFromText: isPrivileged(editor.role), expectedPublishedVersion })
    published()
    announcePublication(slug)
    return { ok: true, ...result, ...(digest === undefined ? {} : { digest }), ...(expectedPublished === undefined ? {} : { expectedPublished }), ...(keptPrivate(draft, await spacePublishes()) ? { keptPrivate: true } : {}) }
  }
  catch (error) {
    if (error instanceof DeckWriteError)
      throw createError({ statusCode: 400, statusMessage: error.message })
    if (error instanceof PublishedVersionChangedError)
      throw publishedConflict()
    throw error
  }
})
