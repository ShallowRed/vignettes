import { ProviderHandleSchema } from '#shared/access'
import { assertOwner } from '../../../utils/access'
import { joinCurrentSpace, useAccountStore } from '../../../utils/users'

/**
 * POST /api/admin/users/invite — pre-provision an account by provider handle so
 * it can be granted deck/project access before its first login (the sharing
 * UI's "authorize on the fly"). Owner only: it feeds the owner's account picker;
 * another sharer of a deck invites through `POST /api/admin/decks/:slug/permissions`.
 * Idempotent: an existing account for this handle is returned untouched. The
 * account joins the space as a viewer when it is not a member.
 */
export default defineEventHandler(async (event) => {
  await assertOwner(event)

  const parsed = ProviderHandleSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'A provider and a valid handle are required' })

  const { created, ...account } = await useAccountStore().invite(parsed.data)
  return { ...account, role: await joinCurrentSpace({ id: account.id, created }, 'viewer') }
})
