import { resolveRole } from '#shared/access'
import { openUserSession } from '../../utils/actor'
import { serverConfig } from '../../utils/config'
import { afterLoginPath } from '../../utils/deck-origin'
import { securityLog } from '../../utils/security-log'
import { joinAtLogin, useAccountStore } from '../../utils/users'

/**
 * GET /auth/google: the Google OAuth handler, which follows the GitHub one.
 * Google has no handle, so the email is the `login`: the catalog displays it,
 * and `NUXT_OWNER_LOGINS` and `NUXT_EDITOR_LOGINS` name it. The `sub` claim
 * stays a string end to end: at ~21 digits it does not fit a JS number. Without
 * a row there is no safe internal id to seal, so a store failure leads to the
 * login page with an error.
 */
export default defineOAuthGoogleEventHandler({
  config: {},
  async onSuccess(event, { user }) {
    const login = (user.email as string).toLowerCase()
    const roles = serverConfig().roleMap
    const verified = user.email_verified === true
    // A role of `NUXT_OWNER_LOGINS` or `NUXT_EDITOR_LOGINS`, the ownership of
    // the first account of the instance, or a pre-provisioned invited account,
    // goes to a verified email only.
    const account = await useAccountStore().upsertOAuthLogin(
      { provider: 'google', providerId: String(user.sub), login, name: user.name, avatarUrl: user.picture },
      { claimInvited: verified, firstIsOwner: verified && roles.owner.length === 0 },
    )
    const role = await joinAtLogin(account, verified ? resolveRole(login, roles) : 'viewer')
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
