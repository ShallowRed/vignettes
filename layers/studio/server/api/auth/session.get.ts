import { getAppSession } from '../../utils/actor'

/**
 * GET /api/auth/session: the account of the session, or null, and its role in
 * the space. An owner or an editor also reads whether the space publishes, in
 * `publishes`. With the space addresses, the answer adds the space of the
 * address, and the spaces of the account with its role in each. A suspended
 * account reads as a visitor, with the reason in `suspension`.
 */
export default defineEventHandler(event => getAppSession(event))
