import type { AccountSpace, Role, TokenScope } from '#shared/access'
import type { RequestSpace } from '../../utils/space'
import { tokenRole } from '#shared/access'
import { assertSignedIn } from '../../utils/access'
import { serverConfig } from '../../utils/config'
import { useAccountStore } from '../../utils/users'

interface CurrentToken {
  login: string
  /** The role of the account in the space of the request, the first one for an address without a space. */
  role: Role
  name: string
  prefix: string
  scope: TokenScope
  expiresAt: string
  /** With the space addresses, the space the address names, `slug` being its current name. */
  space?: Pick<AccountSpace, 'id' | 'slug'>
  /** With the space addresses, the spaces the account has joined and the role the token has in each. */
  spaces?: (Pick<AccountSpace, 'id' | 'slug' | 'name'> & { role: Role })[]
}

/**
 * GET /api/tokens/current: the account and the token of a request made with a
 * personal token. The command line checks a token with it, and chooses the
 * space it works in.
 */
export default defineEventHandler(async (event): Promise<CurrentToken> => {
  const actor = await assertSignedIn(event)
  if (!actor.token)
    throw createError({ statusCode: 400, statusMessage: 'This route expects a personal token' })
  const { name, prefix, scope, expiresAt } = actor.token
  const current = { login: actor.login, role: actor.role, name, prefix, scope, expiresAt: expiresAt.toISOString() }
  if (!serverConfig().spaceAddresses)
    return current
  const space = event.context.requestSpace as RequestSpace
  // A command would open an invitation or a closed space, or ask to choose it.
  const spaces = (await useAccountStore().spaces(actor.id)).filter(({ invited, closingUntil }) => !invited && closingUntil === null)
  return {
    ...current,
    ...(space.slug !== null && { space: { id: space.id, slug: space.slug } }),
    spaces: spaces.map(({ id, slug, name, role }) => ({ id, slug, name, role: tokenRole(role) })),
  }
})
