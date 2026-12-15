import type { ReadPresentation } from '@vignettes/nuxt/presentation-data'
import { serverConfig } from '../utils/config'
import { readPage, startDeckReading } from '../utils/deck-reading'

/**
 * Opens the thread that reads the decks, and gives it to the render of their
 * pages. In development and in a frozen bundle, the render reads the decks itself.
 */
export default defineNitroPlugin((nitro) => {
  if (import.meta.dev || import.meta.prerender || serverConfig().bundle.enabled)
    return
  nitro.hooks.hook('request', (event) => {
    const read: ReadPresentation = (raw, page) => readPage(event, raw, page)
    event.context.readPresentation = read
  })
  // A thread that does not open now opens again at the next reading.
  startDeckReading().catch(error => console.error(`[reading] the thread did not open: ${(error as Error).message}`))
})
