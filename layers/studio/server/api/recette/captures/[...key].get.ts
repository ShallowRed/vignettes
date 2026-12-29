import { assertRecette } from '../../../utils/recette'
import { readCapture } from '../../../utils/recette-branch'

/**
 * GET /api/recette/captures/<subject>/<id>-<width>.png: a capture of the branch
 * recette, read from the development storage of the captures. Development only.
 *
 * @throws {403} the request comes from no owner and carries no pass of one
 * @throws {404} no capture has this name, the kit is off, the space is not the first one, or the server is not in development
 */
export default defineEventHandler(async (event) => {
  if (!import.meta.dev)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  await assertRecette(event)
  const capture = await readCapture(useStorage('recette-captures'), getRouterParam(event, 'key', { decode: true }) ?? '')
  if (!capture)
    throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setResponseHeaders(event, { 'content-type': 'image/png', 'cache-control': 'no-store' })
  return capture
})
