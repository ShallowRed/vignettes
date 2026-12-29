import type { InvitationResult } from '#shared/access'
import { InvitationSchema } from '#shared/access'
import { authorOf } from '#shared/presentations'
import { FolderMissingError } from '../../../db/ports'
import { assertOwner } from '../../../utils/access'
import { securityLog } from '../../../utils/security-log'
import { useProjectStore } from '../../../utils/sources'
import { assertMemberRole, inviteToSpace, limitInvitations } from '../../../utils/users'

const folderMissing = () => createError({ statusCode: 404, statusMessage: 'Unknown folder' })

/**
 * POST /api/admin/users/invite, body `{ provider, handle, role?, folder? }`:
 * make a person a member of the space before their first login, for the owner. A
 * viewer, the default role, may receive a folder to read. A member keeps its
 * role and its grants, and the answer says `joined: false`.
 *
 * @throws {400} `role-not-in-personal-space`: a personal space has one owner, and its other members are viewers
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

  const invited = await inviteToSpace(handle, { role, folder, by: authorOf(actor) }).catch((error) => {
    throw error instanceof FolderMissingError ? folderMissing() : error
  })
  if (invited.joined)
    securityLog(event, 'invitation', { account: invited.id, role, folder }, actor.login)
  return invited
})
