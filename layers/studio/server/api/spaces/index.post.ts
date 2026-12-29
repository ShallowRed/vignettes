import { spaceNameRefusal } from '#shared/origins/space-address'
import { SPACE_NAME_INVALID, SPACE_NAME_TAKEN } from '#shared/spaces'
import { CreateSpaceSchema } from '#shared/spaces/creation'
import { SpaceNameTakenError, SpaceOpeningError } from '../../db/ports'
import { assertSignedIn } from '../../utils/access'
import { serverConfig } from '../../utils/config'
import { useInstanceStores } from '../../utils/db'
import { hitRateLimit } from '../../utils/rate-limit'
import { securityLog } from '../../utils/security-log'
import { assertOpensSpaces } from '../../utils/space-creation'

const ATTEMPTS_PER_ACCOUNT = 20
const WINDOW_MS = 10 * 60_000

/**
 * POST /api/spaces `{ kind, slug, title }`: creates a space that the signed-in
 * account owns, and answers its name. The space does not publish and has the
 * limits of its kind.
 *
 * @throws {400} `space-name-invalid`: no space takes this name
 * @throws {403} `email-unverified`: no provider verified an address of the account
 * @throws {403} `too-many-spaces`: the account has created `MAX_SPACES_PER_ACCOUNT` spaces
 * @throws {409} `personal-space-exists`: the account has its personal space
 * @throws {409} `space-name-taken`: another space has, or has had, this name
 */
export default defineEventHandler(async (event): Promise<{ slug: string }> => {
  assertOpensSpaces()
  const { id, login } = await assertSignedIn(event)
  const parsed = CreateSpaceSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { kind: personal | team, slug, title }' })
  const { kind, slug, title } = parsed.data
  if (spaceNameRefusal(slug, serverConfig().origins))
    throw createError({ statusCode: 400, statusMessage: 'No space takes this name', data: { reason: SPACE_NAME_INVALID } })
  // Each attempt tells whether a name is taken.
  if (!hitRateLimit(`space-creation:${id}`, ATTEMPTS_PER_ACCOUNT, WINDOW_MS))
    throw createError({ statusCode: 429, statusMessage: 'Too many attempts, try again later' })
  try {
    const space = await useInstanceStores().spaces.open({ slug, name: title, kind, account: id })
    securityLog(event, 'space-creation', { created: space.id, name: slug, kind }, login)
    setResponseStatus(event, 201)
    return { slug: space.slug }
  }
  catch (error) {
    if (error instanceof SpaceNameTakenError)
      throw createError({ statusCode: 409, statusMessage: 'This name is taken', data: { reason: SPACE_NAME_TAKEN } })
    if (!(error instanceof SpaceOpeningError))
      throw error
    const { reason } = error
    const statusMessage = 'This account cannot create this space'
    throw reason === 'personal-space-exists'
      ? createError({ statusCode: 409, statusMessage, data: { reason } })
      : createError({ statusCode: 403, statusMessage, data: { reason } })
  }
})
