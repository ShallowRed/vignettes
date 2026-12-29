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
 * GET /auth/dev-login?role=<role>: sign in without OAuth, in development. A
 * production build answers 404, since `import.meta.dev` is false there. Each
 * role has its account, because the database gives the role of a session.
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
