import type { InvitationResult } from '#shared/access'
import { InvitationSchema } from '#shared/access'
import { FolderMissingError } from '../../../db/ports'
import { assertOwner } from '../../../utils/access'
import { securityLog } from '../../../utils/security-log'
import { useProjectStore } from '../../../utils/sources'
import { assertMemberRole, inviteToSpace, limitInvitations } from '../../../utils/users'

const folderMissing = () => createError({ statusCode: 404, statusMessage: 'Unknown folder' })

/**
 * POST /api/admin/users/invite `{ provider, handle, role?, folder? }`: makes a
 * person a member of the space before their first login (owner only), a viewer
 * by default, and gives a viewer the right to read a top-level folder. Another
 * sharer of a deck invites through `POST /api/admin/decks/:slug/permissions`.
 * A member keeps its role and its grants, and the answer says `joined: false`.
 */
export default defineEventHandler(async (event): Promise<InvitationResult> => {
  const actor = await assertOwner(event)

  const parsed = InvitationSchema.safeParse(await readBody(event))
  if (!parsed.success)
    throw createError({ statusCode: 400, statusMessage: 'Body must be { provider, handle, role?, folder? }, with a folder for a viewer alone' })
  const { role, folder, ...handle } = parsed.data
  await assertMemberRole(role)
  limitInvitations(actor)
  if (folder !== undefined && !await useProjectStore().isLive(folder))
    throw folderMissing()

  const invited = await inviteToSpace(handle, { role, folder, by: actor.login ?? 'unknown' }).catch((error) => {
    throw error instanceof FolderMissingError ? folderMissing() : error
  })
  if (invited.joined)
    securityLog(event, 'invitation', { account: invited.id, role, folder }, actor.login)
  return invited
})
