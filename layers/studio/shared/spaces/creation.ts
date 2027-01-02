import { z } from 'zod'
import { isSpaceName } from '../origins/space-address'
import { slugifyProject } from '../projects/schema'
import { SPACE_KINDS } from './index'

/** The longest title a person gives to a space. */
export const SPACE_TITLE_LENGTH = 80

/** The body of `POST /api/spaces`; `isSpaceName` and the addresses of the instance check the name. */
export const CreateSpaceSchema = z.object({
  kind: z.enum(SPACE_KINDS),
  slug: z.string().min(1).max(63),
  title: z.string().trim().min(1).max(SPACE_TITLE_LENGTH),
}).strict()
export type CreateSpace = z.infer<typeof CreateSpaceSchema>

/** The body of `PATCH /api/spaces/:id`: without a `slug`, the address stays. */
export const RenameSpaceSchema = CreateSpaceSchema.pick({ title: true, slug: true }).partial({ slug: true })
export type RenameSpace = z.infer<typeof RenameSpaceSchema>

/** The name a title proposes for the address of a space, empty when no space takes it. */
export function proposedSpaceName(title: string): string {
  const name = slugifyProject(title).slice(0, 63).replace(/-+$/, '')
  return isSpaceName(name) ? name : ''
}
