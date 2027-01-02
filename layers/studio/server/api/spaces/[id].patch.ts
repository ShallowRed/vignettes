import { RenameSpaceSchema } from '#shared/spaces/creation'
import { assertOpensSpaces } from '../../utils/space-creation'
import { renameSpace } from '../../utils/space-lifecycle'

/**
 * PATCH /api/spaces/:id `{ title }`: an owner gives the space another title. Its
 * address stays. 404 on an instance whose accounts create no space, and for a
 * space the account has not joined.
 *
 * @throws {403} `space-suspended`: the operator suspended the space
 */
export default defineEventHandler(async (event) => {
  assertOpensSpaces()
  const parsed = RenameSpaceSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { title }' })
  await renameSpace(event, parsed.data.title)
  return { renamed: true }
})
