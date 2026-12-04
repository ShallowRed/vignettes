import { CreateProjectSchema } from '#shared/projects'
import { isDeckSlug } from '@vignettes/core/deck'
/**
 * POST /api/admin/projects: create a project (a first-class catalog folder),
 * under the slug of the request, else under a slug derived from the title and
 * disambiguated. Privileged only, like deck creation, a personal token of the
 * `write` scope included.
 */
import { isReservedProjectSlug } from '../../../db/slugs'
import { assertPrivileged } from '../../../utils/access'
import { actorLabel } from '../../../utils/actor'
import { useProjectStore } from '../../../utils/sources'

export default defineEventHandler(async (event) => {
  const actor = await assertPrivileged(event)

  const parsed = CreateProjectSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Body must be { title, color?, slug? }' })
  }

  const store = useProjectStore()
  if (parsed.data.slug !== undefined) {
    if (!isDeckSlug(parsed.data.slug))
      throw createError({ statusCode: 400, statusMessage: 'Invalid slug' })
    if (isReservedProjectSlug(parsed.data.slug) || await store.slugExists(parsed.data.slug))
      throw createError({ statusCode: 409, statusMessage: 'Slug not available' })
  }

  const project = await store.create({ title: parsed.data.title, color: parsed.data.color ?? null, icon: parsed.data.icon ?? null, slug: parsed.data.slug })
  console.info(`[catalog] ${actorLabel(actor)} created the folder ${project.slug}`)
  setResponseStatus(event, 201)
  return project
})
