import { LAST_OWNER } from '#shared/spaces'
import { LastOwnerError } from '../db/ports'

/** Awaits a change of the members of a space, and answers 409 to one that would leave the space without an open owner. */
export async function keepingAnOwner<T>(change: Promise<T>): Promise<T> {
  try {
    return await change
  }
  catch (error) {
    if (!(error instanceof LastOwnerError))
      throw error
    throw createError({ statusCode: 409, statusMessage: 'The space keeps an owner whose account is open', data: { reason: LAST_OWNER } })
  }
}
