import { safeRedirectPath, tokenRole } from '#shared/access'
import { RECETTE_PERSONAS } from '#shared/recette/personas'
import { getActor, openUserSession } from '../../utils/actor'
import { assertRecette } from '../../utils/recette'
import { joinCurrentSpace, useAccountStore } from '../../utils/users'

/**
 * POST /auth/recette, body `as=<persona>|anonymous|me&redirect=<path>`: open
 * the app as a persona of the kit, without a session, or as the owner who
 * opened the kit. It takes the pass of the kit (`assertRecette`). The sessions
 * a personal token opens outlive its revocation.
 */
export default defineEventHandler(async (event) => {
  assertMethod(event, 'POST')
  const pass = await assertRecette(event)
  const query = await readBody<Record<string, unknown>>(event) ?? {}
  const persona = RECETTE_PERSONAS.find(p => p.key === query.as)
  const role = query.as === 'me' ? 'owner' : persona?.role
  if (role && tokenRole(role) !== role && (await getActor(event)).token)
    throw createError({ statusCode: 403, statusMessage: 'Un jeton d\'accès n\'ouvre pas de session de propriétaire' })

  if (query.as === 'me') {
    await openUserSession(event, { id: pass.user.id, login: pass.user.login, name: pass.user.name, role: 'owner' })
  }
  else if (query.as === 'anonymous') {
    await clearUserSession(event)
  }
  else {
    if (!persona)
      throw createError({ statusCode: 400, statusMessage: 'Persona inconnue' })
    await useAccountStore().upsertOnLogin({ id: persona.id, login: persona.login, name: persona.name, avatarUrl: null })
    await joinCurrentSpace(persona, persona.role)
    await openUserSession(event, { id: persona.id, login: persona.login, name: persona.name, role: persona.role })
  }

  return sendRedirect(event, safeRedirectPath(query.redirect), 303)
})
