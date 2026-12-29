import { serveDeckAsset } from '../../utils/deck-assets'
import { assertFirstSpace } from '../../utils/space'

/**
 * `/images/**` of the content directory, served with the visibility of the decks
 * referencing the file; the application's own files under `public/images` are
 * static and served first. The content directory belongs to the first space: a
 * deck of another one that names a file would open it to its own readers.
 *
 * @throws {404} the file does not exist, or no deck that the actor may open cites it, or the space is not the first one
 */
export default defineEventHandler((event) => {
  assertFirstSpace()
  return serveDeckAsset(event, 'images', { gated: true })
})
