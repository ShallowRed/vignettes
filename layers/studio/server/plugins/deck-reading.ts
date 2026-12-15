import type { ReadPresentation } from '@vignettes/nuxt/presentation-data'
import { serverConfig } from '../utils/config'
import { readInProcess, readPage, startDeckReading } from '../utils/deck-reading'

/**
 * Opens the thread that reads the decks, and gives it to the render of their
 * pages. In development and in a frozen bundle, the render reads the decks itself.
 */
export default defineNitroPlugin((nitro) => {
  if (import.meta.prerender || serverConfig().bundle.enabled)
    return
  if (import.meta.dev) {
    // The publication reads the deck too, with the format that the modules registered in the server.
    readInProcess(async request => (await import('../reading/answer')).answerTo(request))
    return
  }
  nitro.hooks.hook('request', (event) => {
    const read: ReadPresentation = (raw, page) => readPage(event, raw, page)
    event.context.readPresentation = read
  })
  // A thread that does not open now opens again at the next reading.
  startDeckReading().catch(error => console.error(`[reading] the thread did not open: ${(error as Error).message}`))
})
