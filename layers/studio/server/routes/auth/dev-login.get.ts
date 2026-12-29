import { RoleSchema, safeRedirectPath } from '#shared/access'
import { openUserSession } from '../../utils/actor'
import { joinFirstSpace, useAccountStore } from '../../utils/users'

// Deterministic, high ids that cannot collide with real GitHub user ids in dev.
const DEV_ACCOUNTS = {
  owner: { id: 900_000_001, login: 'dev-owner', name: 'Dev Owner' },
  editor: { id: 900_000_002, login: 'dev-editor', name: 'Dev Editor' },
  viewer: { id: 900_000_003, login: 'dev-viewer', name: 'Dev Viewer' },
} as const

/**
 * GET /auth/dev-login?role=<role>: sign in without OAuth, in development. It
 * opens a session for the synthetic account of the role, owner by default, in
 * the first space, then leads to `redirect`. In a production build
 * `import.meta.dev` is `false`, and the route always answers 404.
 *
 * The server reads the role from the database (`resolveActor`), so the route
 * writes the account and its membership with its role. An existing account keeps
 * its role, hence one account per role.
 *
 * @throws {404} the server is not in development
 */
export default defineEventHandler(async (event) => {
  if (!import.meta.dev)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })

  const query = getQuery(event)
  const parsed = RoleSchema.safeParse(query.role)
  const role = parsed.success && parsed.data !== 'anonymous' ? parsed.data : 'owner'
  const account = DEV_ACCOUNTS[role]

  // Bootstrap the row with its role (DB stays the authority on subsequent logins).
  await useAccountStore()
    .upsertOnLogin({ id: account.id, login: account.login, name: account.name, avatarUrl: null })
    .then(() => joinFirstSpace(account, role))
    .catch(() => {})

  await openUserSession(event, { id: account.id, login: account.login, name: account.name, role })

  return sendRedirect(event, safeRedirectPath(query.redirect))
})
