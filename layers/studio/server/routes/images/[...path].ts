import { serveDeckAsset } from '../../utils/deck-assets'
import { assertFirstSpace } from '../../utils/space'

/**
 * `/images/**` of the content directory, for whoever may open a deck that cites
 * the file. The files of `public/images` are served first. The route answers in
 * the first space alone: a deck of another one that names a file would open it
 * to its own readers.
 */
export default defineEventHandler((event) => {
  assertFirstSpace()
  return serveDeckAsset(event, 'images', { gated: true })
})
