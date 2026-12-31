import { isPrivileged } from '#shared/access'
import { authorOf, keptPrivate } from '#shared/presentations'
import { DeckWriteError } from '@vignettes/core/deck'
import { isDigest, textDigest } from '@vignettes/core/digest'
import { PublishedVersionChangedError } from '../../../db/ports'
import { assertCanEditDeck } from '../../../utils/access'
import { forgetActor } from '../../../utils/actor'
import { announcePublication, currentDraftText } from '../../../utils/collab'
import { assertPublishable } from '../../../utils/publication'
import { useDbContent } from '../../../utils/sources'
import { spacePublishes } from '../../../utils/space'
import { countText } from '../../../utils/text-volume'

function publishedConflict() {
  return createError({
    statusCode: 409,
    statusMessage: 'The published version differs from the one this publication was asked over',
    data: { conflict: true },
  })
}

/**
 * POST /api/presentations/:slug/publish, body `{ digest?, expectedPublished?
 * }`: publish the draft of a deck as a new version. The client sends the digest
 * of the draft it read, and in `expectedPublished` that of the published text,
 * null when nothing was published. `keptPrivate` says that the space does not
 * allow the status the text asks for.
 *
 * @throws {400} `data.problems`: the draft holds an error of `checkDeck`, or is too heavy to read
 * @throws {409} `data.conflict`: the draft or the published version is another one than the client read
 * @throws {429} `text-volume`: the account wrote too much text in a few minutes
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

  countText(asker, draft)

  // A text that holds an error stays a draft (docs/decisions/0020).
  const published = await assertPublishable(event, draft, asker)
  // The role, the right to edit, the freeze and the trash may have changed during the reading.
  forgetActor(event)
  const editor = await assertCanEditDeck(event, slug, { contentToken: true })

  try {
    // An account without a global role sets no access axis from the text it publishes.
    const result = await useDbContent().writer.save({ slug, raw: draft, actor: authorOf(editor), accessFromText: isPrivileged(editor.role), expectedPublishedVersion })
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
