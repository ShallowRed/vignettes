import { spaceNameRefusal } from '#shared/origins/space-address'
import { SPACE_NAME_INVALID, SPACE_NAME_TAKEN } from '#shared/spaces'
import { SpaceNameTakenError } from '../db/ports'
import { opensSpaces, serverConfig } from './config'
import { hitRateLimit } from './rate-limit'

/** How many names an account tries per `WINDOW_MS`, for a new space or another address: each attempt tells whether a name is taken. */
const ATTEMPTS_PER_ACCOUNT = 20
const WINDOW_MS = 10 * 60_000

/** 404 on an instance whose accounts create no space. */
export function assertOpensSpaces(): void {
  if (!opensSpaces())
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
}

/** Gives a space a name for an account, through `write`, and answers the refusals of the name. */
export async function namingSpace<T>(account: number, slug: string, write: () => Promise<T>): Promise<T> {
  if (spaceNameRefusal(slug, serverConfig().origins))
    throw createError({ statusCode: 400, statusMessage: 'No space takes this name', data: { reason: SPACE_NAME_INVALID } })
  if (!hitRateLimit(`space-name:${account}`, ATTEMPTS_PER_ACCOUNT, WINDOW_MS))
    throw createError({ statusCode: 429, statusMessage: 'Too many attempts, try again later' })
  try {
    return await write()
  }
  catch (error) {
    if (error instanceof SpaceNameTakenError)
      throw createError({ statusCode: 409, statusMessage: 'This name is taken', data: { reason: SPACE_NAME_TAKEN } })
    throw error
  }
}
