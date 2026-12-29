import { safeRedirectPath } from '#shared/access'
import { getActor } from '../../utils/actor'
import { clearRecettePass } from '../../utils/recette'
import { securityLog } from '../../utils/security-log'
import { useAccountStore } from '../../utils/users'

/**
 * POST /auth/logout, body `redirect=<path>`: end every session of the account,
 * since a copy of a sealed cookie stays readable. Another method answers 405,
 * so that a link or an image on another site cannot sign the visitor out.
 */
export default defineEventHandler(async (event) => {
  assertMethod(event, 'POST')
  const actor = await getActor(event)
  if (actor.id) {
    await useAccountStore().endSessions(actor.id)
    securityLog(event, 'logout', { account: actor.id }, actor.login)
  }
  await clearUserSession(event)
  clearRecettePass(event)
  const body = await readBody<{ redirect?: unknown }>(event).catch(() => null)
  return sendRedirect(event, safeRedirectPath(body?.redirect), 303)
})
