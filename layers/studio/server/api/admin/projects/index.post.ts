import { CreateProjectSchema } from '#shared/projects'
import { isDeckSlug, joinFolderPath } from '@vignettes/core/deck'
import { ParentFolderNotLiveError } from '../../../db/ports'
import { isReservedProjectSlug } from '../../../db/slugs'
import { assertPrivileged } from '../../../utils/access'
import { actorLabel } from '../../../utils/actor'
import { useProjectStore } from '../../../utils/sources'

/**
 * POST /api/admin/projects: create a project (a first-class catalog folder),
 * under `parent` when given, a live top-level folder, as a subfolder. Its
 * segment is the slug of the request, else one derived from the title and
 * disambiguated. Privileged only, like deck creation, a personal token of the
 * `write` scope included.
 *
 * @throws {400} the body is invalid, or `parent` names no live top-level folder
 * @throws {409} the path is taken, in the trash included, or reserved
 */
export default defineEventHandler(async (event) => {
  const actor = await assertPrivileged(event)

  const parsed = CreateProjectSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { title, color?, icon?, parent?, slug? }' })
  }

  const store = useProjectStore()
  const { parent, slug } = parsed.data
  const noParent = () => createError({ statusCode: 400, statusMessage: `No top-level folder "${parent}"` })
  if (parent !== undefined && !isDeckSlug(parent))
    throw noParent()
  if (slug !== undefined) {
    if (!isDeckSlug(slug))
      throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
    const path = joinFolderPath(parent, slug)
    if (isReservedProjectSlug(path) || await store.slugExists(path))
      throw createError({ statusCode: 409, statusMessage: 'Slug not available' })
  }

  const project = await store.create({ title: parsed.data.title, color: parsed.data.color ?? null, icon: parsed.data.icon ?? null, parent, slug }).catch((error) => {
    throw error instanceof ParentFolderNotLiveError ? noParent() : error
  })
  console.info(`[catalog] ${actorLabel(actor)} created the folder ${project.slug}`)
  setResponseStatus(event, 201)
  return project
})
