import { safeRedirectPath } from '#shared/access'
import { getActor } from '../../utils/actor'
import { clearRecettePass } from '../../utils/recette'
import { securityLog } from '../../utils/security-log'
import { useAccountStore } from '../../utils/users'

/**
 * POST /auth/logout, body `redirect=<path>`: ends every session of the account,
 * on every device, clears the cookie, then leads to that page of the instance,
 * or to the home page. A sealed cookie stays readable after the browser drops it,
 * and the session version is what refuses a copy. Another method answers 405,
 * so that a link or an image on another site cannot sign the visitor out.
 */
export default defineEventHandler(async (event) => {
  assertMethod(event, 'POST')
  const actor = await getActor(event)
  // An account that its person closed signs out as an open one does.
  const { id, login } = actor.closing ?? actor
  if (id) {
    await useAccountStore().endSessions(id)
    securityLog(event, 'logout', { account: id }, login)
  }
  await clearUserSession(event)
  clearRecettePass(event)
  const body = await readBody<{ redirect?: unknown }>(event).catch(() => null)
  return sendRedirect(event, safeRedirectPath(body?.redirect), 303)
})
