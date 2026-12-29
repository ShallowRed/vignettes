import { listTemplates } from '../utils/templates'

/** GET /api/templates: the ids of the templates a new deck can start from, the default one first. */
export default defineEventHandler(async (): Promise<string[]> => {
  return await listTemplates()
})
