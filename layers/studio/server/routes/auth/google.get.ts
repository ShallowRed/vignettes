/**
 * Google OAuth handler, mirror of the GitHub one. Google has no handle, so the
 * email doubles as `login` — it is both what the catalog displays and what the
 * bootstrap role map (`NUXT_OWNER_LOGINS` / `NUXT_EDITOR_LOGINS`) keys on. The
 * `sub` claim stays a string end to end: at ~21 digits it does not fit a JS
 * number. No database fallback here — without a row there is no safe internal
 * id to seal, so a store failure falls through to onError (fail closed).
 */

import { resolveRole } from '#shared/access'
import { openUserSession } from '../../utils/actor'
import { serverConfig } from '../../utils/config'
import { afterLoginPath } from '../../utils/deck-origin'
import { securityLog } from '../../utils/security-log'
import { joinCurrentSpace, useAccountStore } from '../../utils/users'

export default defineOAuthGoogleEventHandler({
  config: {},
  async onSuccess(event, { user }) {
    const login = (user.email as string).toLowerCase()
    const roles = serverConfig().roleMap
    const verified = user.email_verified === true
    const account = await useAccountStore().upsertOAuthLogin(
      { provider: 'google', providerId: String(user.sub), login, name: user.name, avatarUrl: user.picture },
      { claimInvited: verified },
    )
    // A role of `NUXT_OWNER_LOGINS` or `NUXT_EDITOR_LOGINS`, the ownership of
    // the first account of the instance, or a pre-provisioned invited account,
    // goes to a verified email only.
    const owns = verified && account.first && roles.owner.length === 0
    const role = await joinCurrentSpace(account, owns ? 'owner' : verified ? resolveRole(login, roles) : 'viewer')
    const id = account.id

    await openUserSession(event, { id, login, name: user.name, avatar: user.picture, role })
    securityLog(event, 'login', { provider: 'google', account: id, email: verified ? 'verified' : 'unverified' }, login)

    const intended = getCookie(event, 'auth_redirect')
    deleteCookie(event, 'auth_redirect')
    return sendRedirect(event, afterLoginPath(event, intended))
  },
  onError(event, error) {
    console.error('Google OAuth error:', error)
    securityLog(event, 'login-failure', { provider: 'google' })
    return sendRedirect(event, '/login?error=oauth_failed')
  },
})
