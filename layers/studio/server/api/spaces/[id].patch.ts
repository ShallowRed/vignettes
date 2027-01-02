import { RenameSpaceSchema } from '#shared/spaces/creation'
import { assertOpensSpaces } from '../../utils/space-creation'
import { renameSpace } from '../../utils/space-lifecycle'

/**
 * PATCH /api/spaces/:id `{ title, slug? }`: an owner gives the space another
 * title, and another address when there is a `slug`. The earlier address leads
 * to the current one, and no other space takes it. 404 on an instance whose
 * accounts create no space, and for a space the account has not joined.
 *
 * @throws {400} `space-name-invalid`: no space takes this name
 * @throws {403} `space-suspended`: the operator suspended the space
 * @throws {403} `space-name-limit`: the space has had `MAX_SPACE_NAMES` names
 * @throws {409} `space-name-taken`: another space has, or has had, this name
 */
export default defineEventHandler(async (event) => {
  assertOpensSpaces()
  const parsed = RenameSpaceSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { title, slug? }' })
  await renameSpace(event, parsed.data)
  return { renamed: true }
})
