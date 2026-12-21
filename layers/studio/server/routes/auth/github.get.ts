/**
 * GitHub OAuth handler. Upserts the account and its membership of the space;
 * the database owns the role from then on, the env map (`NUXT_OWNER_LOGINS` /
 * `NUXT_EDITOR_LOGINS`) only seeds the first login. The role in the session is
 * a display snapshot, not an authority (see `resolveActor`). Without a row
 * there is no safe internal id to seal, so a store failure falls through to
 * onError (fail closed).
 */

import { resolveRole } from '#shared/access'
import { openUserSession } from '../../utils/actor'
import { serverConfig } from '../../utils/config'
import { afterLoginPath } from '../../utils/deck-origin'
import { securityLog } from '../../utils/security-log'
import { joinCurrentSpace, useAccountStore } from '../../utils/users'

export default defineOAuthGitHubEventHandler({
  config: {},
  async onSuccess(event, { user }) {
    // Identity is (provider, providerId); the returned internal id, equal to
    // the GitHub id for rows that predate 0010, is what the session carries.
    const roles = serverConfig().roleMap
    const account = await useAccountStore().upsertOAuthLogin(
      { provider: 'github', providerId: String(user.id), login: user.login, name: user.name, avatarUrl: user.avatar_url },
      // The login is issued by GitHub itself, so it may claim an invitation.
      { claimInvited: true },
    )
    // Without an owner in the role map, the first account of the instance owns it.
    const role = await joinCurrentSpace(account, account.first && roles.owner.length === 0 ? 'owner' : resolveRole(user.login, roles))
    const id = account.id

    await openUserSession(event, { id, login: user.login, name: user.name, avatar: user.avatar_url, role })
    securityLog(event, 'login', { provider: 'github', account: id }, user.login)

    const intended = getCookie(event, 'auth_redirect')
    deleteCookie(event, 'auth_redirect')
    return sendRedirect(event, afterLoginPath(event, intended))
  },
  onError(event, error) {
    console.error('GitHub OAuth error:', error)
    securityLog(event, 'login-failure', { provider: 'github' })
    return sendRedirect(event, '/login?error=oauth_failed')
  },
})
